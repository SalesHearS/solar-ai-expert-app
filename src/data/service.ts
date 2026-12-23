/**
 * Client-side application service. Enforces domain rules before writing (Security Rules re-enforce them
 * server-side in Firebase mode) and routes trusted operations (quote issue, reminders, audit) to the server.
 */
import type { DocStore } from './store';
import { prepareEngine, serverIssueQuote, serverOnActivity, serverOnDispute, serverOnLeadAssign, serverOnTaskComment, serverOnTaskWrite, serverRunReminders, serverSyncLeadDocuments, loadStorageSettings, loadCommercialPolicy, type DiscountRequest, type DocSyncResult, type DocumentStorageSettings, writeAudit, tenantPath, type CatalogDoc, type PricebookDoc, type QuoteHeader, type TariffDoc, type ReminderRunResult } from '../domain/server';
import { dispatchOutbox, parseMentions, SimulatedAdapter, type DispatchResult, type OutboxMessage } from '../domain/notify';
import { SimulatedStorage, type DocSyncRecord } from '../domain/docsync';
import { validatePolicy, type CommercialCheck, type CommercialPolicy } from '../domain/commercial';

export interface ApprovalRecord { id: string; kind: string; status: string; report_id: string; quote_id: string; version: number; requested_at: string; decided_by: string | null; decision_note: string | null; policy_check?: CommercialCheck; discount_vnd?: number; discount_reason?: string | null }
import type { PdfFonts } from '../domain/pdf';
import { bucketByDue, computeKpis, openTask } from '../domain/crm';
import { nextActions, STALE_DAYS, teamAttention, tomorrow, type NextAction, type RepAttention } from '../domain/actions';
import { appeal as appealCase, assignReviewer, closeCase, decide, isActiveDispute, openDispute, type Dispute, type DisputeOutcome } from '../domain/disputes';
import { leadInputSchema, normalizedFields, transition, type LeadInput } from '../domain/leads';
import { importFileSchema, leadFields, sizingNote } from '../domain/projectImport';
import { QualityError, canRecordAction, canVerify, qualityKpis, validateNewIssue, validateSupplier, type CustomerFeedback, type ManagementReview, type QualityIssue, type QualityKind, type QualitySeverity, type Supplier, type SupplierCategory, type SupplierScores, type SupplierStatus } from '../domain/quality';
import { DEFAULT_GRID_FACTOR, portfolioEsg, validGridFactor, type GridFactor } from '../domain/esg';
import { installFileSchema, validTiers, type InstallPriceDoc, type InstallTier } from '../domain/installPrices';
import { findDuplicates } from '../domain/dedup';
import { followupsToSuppress, planDue, rebaseRoutine, snooze, type FollowupChoice } from '../domain/followup';
import { taskTransition } from '../domain/tasks';
import { uuid } from '../domain/canonical';
import type { QuoteVersion } from '../domain/quote';
import type { Survey } from '../domain/survey';
import type { Activity, ActivityKind, AuditEvent, Consent, Followup, Invite, Lead, LeadStatus, Member, NotificationRecord, Role, Task, TaskComment, TaskStatus } from '../domain/types';
import { ROLES } from '../domain/types';
import type { Pricebook } from '../engine/pricebook';
import { DEFAULT_FINANCE, DEFAULT_TEMPS } from '../fixtures/demo';
import { localDate } from '../engine/time';
import { t } from '../i18n';
import type { FinanceAssumptions } from '../engine/candidates';

export interface Session { uid: string; tenantId: string; role: Role; displayName: string; email: string }

/** Server calls: DEMO runs them in-browser, Firebase calls HTTPS callable functions. */
export interface ServerApi {
  issueQuote(leadId: string, validityDays: number, finance: FinanceAssumptions, discount?: DiscountRequest | null): Promise<QuoteVersion>;
  runReminders(): Promise<ReminderRunResult>;
  /** DEMO writes audit locally; in Firebase mode audit is written by Firestore triggers, so this is a no-op. */
  audit(e: { action: string; entity: string; entity_id: string; before?: unknown; after?: unknown; reason?: string | null }): Promise<void>;
  /** DEMO runs the notification trigger logic in-browser; in Firebase mode Firestore triggers do it, so this is a no-op. */
  onEvent(e: ServerEvent): Promise<void>;
  /** DEMO delivers the outbox through simulated Telegram/Zalo adapters; Firebase mode uses the scheduled function. */
  dispatchOutbox(): Promise<DispatchResult>;
  /** File the lead's documents to the tenant's Drive/OneDrive (simulated adapters in DEMO). */
  syncDocuments(leadId: string): Promise<DocSyncResult>;
}

export type ServerEvent =
  | { type: 'activity'; activity: Activity }
  | { type: 'task_comment'; comment: TaskComment }
  | { type: 'task_write'; before: Task | null; after: Task }
  | { type: 'lead_assign'; before: Lead; after: Lead }
  | { type: 'dispute'; before: Dispute | null; after: Dispute };

export class ValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string>) { super(Object.values(fieldErrors).join('; ')); }
}

/** Simulated channel adapters shared by the DEMO session (no network, no tokens). */
export const demoAdapters = [new SimulatedAdapter('telegram'), new SimulatedAdapter('zalo')];
/** Simulated Google Drive and OneDrive for the DEMO (in-memory folder trees, no OAuth). */
export const demoStorage = [new SimulatedStorage('gdrive'), new SimulatedStorage('onedrive')];

export interface BrowserServerOptions {
  fonts?: () => Promise<PdfFonts>;
  /** DEMO issues watermarked DEMO quotes; a real tenant only does when this is deliberately enabled. */
  allowDemo?: boolean;
  /** Spark plan: no server to vouch for the policy check, so every discount goes to the CFO. */
  discountsNeedCfo?: boolean;
  /** Spark plan: each person runs reminders for their own leads and notifications. */
  scopedReminders?: boolean;
  channelAdapters?: typeof demoAdapters;
  storageAdapters?: typeof demoStorage;
}

/** DEMO: the in-browser "server" over the local store, with simulated channels and storage. */
export function demoServerApi(store: DocStore, session: () => Session, clock: () => string, opts: { fonts?: () => Promise<PdfFonts> } = {}): ServerApi {
  return browserServerApi(store, session, clock, { ...opts, allowDemo: true, channelAdapters: demoAdapters, storageAdapters: demoStorage });
}

/**
 * Server steps run in the signed-in user's browser: the DEMO, and the free Firebase Spark plan (no Cloud Functions),
 * where Firestore rules (firestore.spark.rules) bind every write to the caller and keep issued records immutable.
 */
export function browserServerApi(store: DocStore, session: () => Session, clock: () => string, opts: BrowserServerOptions = {}): ServerApi {
  const channelAdapters = opts.channelAdapters ?? [];
  const storageAdapters = opts.storageAdapters ?? [];
  return {
    issueQuote: (leadId, validityDays, finance, discount) => {
      const s = session();
      return serverIssueQuote(store, { tenantId: s.tenantId, leadId, actor: { uid: s.uid, displayName: s.displayName, role: s.role }, now: clock(), validityDays, finance, temps: DEFAULT_TEMPS, allowDemo: opts.allowDemo ?? false, discount: discount ?? null, discountsNeedCfo: opts.discountsNeedCfo ?? false });
    },
    runReminders: async () => {
      const s = session();
      if (!opts.scopedReminders) return serverRunReminders(store, s.tenantId, clock());
      // Leads this person can see, read the way the rules allow (managers all; others own or assigned).
      const tp = `tenants/${s.tenantId}/leads`;
      const leads = ['manager', 'admin', 'cfo'].includes(s.role) ? await store.list<Lead>(tp)
        : [...new Map([...(await store.list<Lead>(tp, [{ field: 'owner_uid', op: '==', value: s.uid }])), ...(await store.list<Lead>(tp, [{ field: 'assignee_uids', op: 'array-contains', value: s.uid }]))].map((l) => [l.id, l])).values()];
      return serverRunReminders(store, s.tenantId, clock(), { uid: s.uid, leads });
    },
    audit: async (e) => { const s = session(); await writeAudit(store, { id: uuid(), tenant_id: s.tenantId, at: clock(), actor_uid: s.uid, request_id: uuid(), ...e }); },
    onEvent: async (e) => {
      const s = session();
      if (e.type === 'activity') await serverOnActivity(store, s.tenantId, e.activity, clock());
      else if (e.type === 'task_comment') await serverOnTaskComment(store, s.tenantId, e.comment, clock());
      else if (e.type === 'task_write') await serverOnTaskWrite(store, s.tenantId, e.before, e.after, s.uid, clock());
      else if (e.type === 'lead_assign') await serverOnLeadAssign(store, s.tenantId, e.before, e.after, s.uid, clock());
      else await serverOnDispute(store, s.tenantId, e.before, e.after, clock());
    },
    dispatchOutbox: () => dispatchOutbox(store, session().tenantId, channelAdapters, clock()),
    syncDocuments: async (leadId) => {
      const s = session();
      const fonts = opts.fonts ?? (async () => (await import('./pdfFonts')).loadBrowserFonts());
      const { renderQuotePdf } = await import('../domain/pdf');
      return serverSyncLeadDocuments(store, s.tenantId, leadId, { adapters: storageAdapters, renderPdf: async (q) => renderQuotePdf(q, await fonts(), 'customer'), actor: { uid: s.uid, displayName: s.displayName, role: s.role }, now: clock() });
    },
  };
}

export class SalesService {
  constructor(public readonly store: DocStore, public readonly session: Session, private server: ServerApi, private clock: () => string = () => new Date().toISOString()) {}

  private get tp() { return tenantPath(this.session.tenantId); }
  private meta() {
    const now = this.clock();
    return { tenant_id: this.session.tenantId, created_at: now, created_by: this.session.uid, updated_at: now, updated_by: this.session.uid, schema_version: 1 };
  }
  private stamp() { return { updated_at: this.clock(), updated_by: this.session.uid }; }
  private seesAll() { return ['manager', 'admin', 'cfo'].includes(this.session.role); }

  // ---------- members ----------
  async listMembers(): Promise<Member[]> {
    return this.store.list<Member>(`${this.tp}/members`).catch(() => [this.selfMember()]);
  }
  /** Pipeline export (customers with their latest quote and next follow-up), limited to what this person can see. */
  async exportPipelineCsv(header: string[], statusLabel: (s: string) => string): Promise<string> {
    const d = await this.crmData();
    const { pipelineCsv } = await import('../domain/exportCsv');
    await this.server.audit({ action: 'export.pipeline', entity: 'tenant', entity_id: this.session.tenantId, after: { rows: d.leads.length } });
    return pipelineCsv({ ...d, header, statusLabel });
  }

  // ---------- team: invitations and memberships (admin) ----------
  async listInvites(): Promise<Invite[]> {
    if (!['manager', 'admin'].includes(this.session.role)) return [];
    return (await this.store.list<Invite>(`${this.tp}/invites`)).sort((a, b) => b.invited_at.localeCompare(a.invited_at));
  }
  /** Invite a Google account with a role. They join by signing in with that Google account. */
  async inviteMember(p: { email: string; display_name: string; role: Role }): Promise<Invite> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can invite people.');
    const email = p.email.trim().toLowerCase();
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (!ROLES.includes(p.role)) throw new Error('Choose a role.');
    if ((await this.listMembers()).some((m) => m.email.toLowerCase() === email)) throw new Error('This person is already a member.');
    const inv: Invite = { email, tenant_id: this.session.tenantId, role: p.role, display_name: p.display_name.trim() || email, invited_by: this.session.uid, invited_at: this.clock(), accepted_uid: null, accepted_at: null };
    const existing = await this.store.get<Invite>(`${this.tp}/invites/${email}`);
    if (existing?.accepted_uid) throw new Error('This person is already a member.');
    if (existing) await this.store.update(`${this.tp}/invites/${email}`, { role: inv.role, display_name: inv.display_name, invited_at: inv.invited_at });
    else await this.store.create(`${this.tp}/invites/${email}`, inv);
    await this.server.audit({ action: 'member.invite', entity: 'invite', entity_id: email, after: { role: inv.role } });
    return inv;
  }
  async setMember(uid: string, patch: { role?: Role; active?: boolean; display_name?: string }): Promise<void> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can change memberships.');
    if (uid === this.session.uid) throw new Error('You cannot change your own membership.');
    const cur = await this.store.get<Member>(`${this.tp}/members/${uid}`);
    if (!cur) throw new Error('Member not found.');
    const name = patch.display_name?.trim();
    if (patch.display_name !== undefined && (!name || name.length > 80)) throw new Error('Enter a name of 1 to 80 characters.');
    const next: Member = { ...cur, ...(patch.role ? { role: patch.role } : {}), ...(patch.active === undefined ? {} : { active: patch.active }), ...(name ? { display_name: name } : {}) };
    await this.store.set(`${this.tp}/members/${uid}`, next);
    await this.server.audit({ action: 'member.update', entity: 'member', entity_id: uid, before: { role: cur.role, active: cur.active, display_name: cur.display_name }, after: { role: next.role, active: next.active, display_name: next.display_name } });
  }

  private selfMember(): Member { return { uid: this.session.uid, tenant_id: this.session.tenantId, email: this.session.email, display_name: this.session.displayName, role: this.session.role, active: true }; }

  // ---------- leads ----------
  async listLeads(): Promise<Lead[]> {
    let leads: Lead[];
    if (this.seesAll()) leads = await this.store.list<Lead>(`${this.tp}/leads`);
    else {
      const [own, assigned] = await Promise.all([
        this.store.list<Lead>(`${this.tp}/leads`, [{ field: 'owner_uid', op: '==', value: this.session.uid }]),
        this.store.list<Lead>(`${this.tp}/leads`, [{ field: 'assignee_uids', op: 'array-contains', value: this.session.uid }]),
      ]);
      const map = new Map([...own, ...assigned].map((l) => [l.id, l]));
      leads = [...map.values()];
    }
    return leads.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  /** Returns null for leads this user may not access (Firestore Rules enforce the same in Firebase mode). */
  async getLead(id: string): Promise<Lead | null> {
    const lead = await this.store.get<Lead>(`${this.tp}/leads/${id}`).catch(() => null);
    return lead && this.canAccess(lead) ? lead : null;
  }
  private canAccess(l: Pick<Lead, 'owner_uid' | 'assignee_uids'>): boolean {
    return this.seesAll() || l.owner_uid === this.session.uid || l.assignee_uids.includes(this.session.uid);
  }
  private async requireLead(id: string): Promise<Lead> {
    const l = await this.getLead(id);
    if (!l) throw new Error('Lead not found or not accessible.');
    return l;
  }

  /** Validate and look for duplicates among leads this user can see. Never merges. */
  async checkLead(input: LeadInput) {
    const parsed = leadInputSchema.safeParse(input);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0] ?? 'form')] ??= i.message;
      throw new ValidationError(fe);
    }
    const norm = normalizedFields(parsed.data);
    const visible = await this.listLeads();
    return { data: parsed.data, norm, duplicates: findDuplicates({ ...norm, customer_name: parsed.data.customer_name }, visible) };
  }

  /**
   * DEMO only: load the company's project sizing sheet (as JSON) into this browser. Projects without phone or email
   * are allowed here because the sheet has none; each gets a sizing note listing what is still missing.
   * Re-importing the same file skips projects already loaded.
   */
  async importProjects(file: unknown): Promise<{ created: number; skipped: number; leadIds: string[] }> {
    if (!['sales', 'manager', 'admin'].includes(this.session.role)) throw new Error('Your role cannot import projects.');
    const parsed = importFileSchema.safeParse(file);
    if (!parsed.success) throw new Error('This file is not a Solar AI Expert project import (format sae-project-import-v1).');
    const existing = new Set((await this.listLeads()).map((l) => l.lead_source));
    let created = 0; let skipped = 0; const leadIds: string[] = [];
    for (const p of parsed.data.projects) {
      const f = leadFields(p);
      if (existing.has(f.lead_source)) { skipped++; continue; }
      const id = uuid();
      const lead: Lead = {
        id, ...this.meta(), status: 'new', customer_name: f.customer_name, phone: '', email: '', address: f.address, contact_person: f.contact_person, lead_source: f.lead_source, notes: f.notes,
        ...normalizedFields({ phone: '', email: '', address: f.address }), owner_uid: this.session.uid, assignee_uids: [],
        consent: null, disqualification_reason: null, lost_reason: null, duplicate_warnings: [],
        status_history: [{ status: 'new', at: this.clock(), by: this.session.uid }],
      };
      await this.store.create(`${this.tp}/leads/${id}`, lead);
      await this.addActivity(id, 'created', `Imported from ${parsed.data.source}`, false);
      await this.addActivity(id, 'note', sizingNote(p, parsed.data.source), false);
      await this.server.audit({ action: 'lead.import', entity: 'lead', entity_id: id, after: { lead_source: f.lead_source } });
      created++; leadIds.push(id);
    }
    return { created, skipped, leadIds };
  }

  async createLead(input: LeadInput, opts: { acknowledgedDuplicates: boolean; consent: Consent | null }): Promise<Lead> {
    const { data, norm, duplicates } = await this.checkLead(input);
    if (duplicates.length && !opts.acknowledgedDuplicates) throw new ValidationError({ duplicates: 'leads.errors.duplicatesNotAcknowledged' });
    const id = uuid();
    const lead: Lead = {
      id, ...this.meta(), status: 'new', ...data, ...norm, owner_uid: this.session.uid, assignee_uids: [],
      consent: opts.consent, disqualification_reason: null, lost_reason: null, duplicate_warnings: duplicates,
      status_history: [{ status: 'new', at: this.clock(), by: this.session.uid }],
    };
    await this.store.create(`${this.tp}/leads/${id}`, lead);
    await this.addActivity(id, 'created', 'Lead created', true);
    await this.server.audit({ action: 'lead.create', entity: 'lead', entity_id: id, after: lead });
    return lead;
  }

  async updateLead(id: string, patch: Partial<Pick<Lead, 'notes' | 'contact_person' | 'lead_source' | 'address'>>): Promise<void> {
    const before = await this.getLead(id);
    const p: Record<string, unknown> = { ...patch, ...this.stamp() };
    if (patch.address !== undefined) p.address_normalized = normalizedFields({ phone: '', email: '', address: patch.address }).address_normalized;
    await this.store.update(`${this.tp}/leads/${id}`, p);
    await this.server.audit({ action: 'lead.update', entity: 'lead', entity_id: id, before, after: p });
  }

  // ---------- personal data: access, erasure, retention (VN Law 91/2025/QH15, Decree 356/2025/NĐ-CP) ----------
  /** Everything the app holds about one customer, for an access request. Manager or admin; the export is audited. */
  async exportCustomerData(id: string): Promise<{ format: 'sae-customer-data-v1'; exported_at: string; exported_by: string; lead: Lead; activities: Activity[]; surveys: Survey[]; followups: Followup[]; quote_versions: QuoteVersion[] }> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only a manager or an admin can export a customer’s data.');
    const lead = await this.requireLead(id);
    const out = {
      format: 'sae-customer-data-v1' as const, exported_at: this.clock(), exported_by: this.session.uid, lead,
      activities: await this.listActivities(id), surveys: await this.store.list<Survey>(`${this.tp}/leads/${id}/surveys`),
      followups: await this.listFollowups(id), quote_versions: await this.store.list<QuoteVersion>(`${this.tp}/quotes/${id}/versions`),
    };
    await this.server.audit({ action: 'privacy.export', entity: 'lead', entity_id: id });
    return out;
  }
  /**
   * Admin: remove a customer's personal data from the lead and its surveys (name, phone, email, address, contact,
   * notes, site location). Issued quote versions and the append-only activity log are kept unchanged as business
   * records with their own legal retention; the lead is marked erased so nobody re-uses it.
   */
  async eraseCustomerData(id: string, reason: string): Promise<void> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can erase a customer’s personal data.');
    if (reason.trim().length < 5) throw new Error('Give the reason (e.g. the customer’s request and its date).');
    const lead = await this.requireLead(id);
    if (lead.erased) throw new Error('This customer’s personal data was already erased.');
    if (lead.dispute_id) throw new Error('Close the open dispute on this lead first.');
    const erased = { at: this.clock(), by: this.session.uid, reason: reason.trim() };
    await this.store.update(`${this.tp}/leads/${id}`, {
      customer_name: ERASED_NAME, phone: '', phone_normalized: '', email: '', email_normalized: '', address: '', address_normalized: '',
      contact_person: '', notes: '', consent: lead.consent ? { ...lead.consent, withdrawn_at: erased.at } : null, erased, ...this.stamp(),
    });
    for (const sv of await this.store.list<Survey>(`${this.tp}/leads/${id}/surveys`)) {
      await this.store.update(`${this.tp}/leads/${id}/surveys/${sv.id}`, { site: { ...sv.site, address: '', mapsUrl: '', lat: null, lon: null }, photos: [], goals: { ...sv.goals, notes: '' }, updated_at: this.clock() });
    }
    await this.server.audit({ action: 'privacy.erase', entity: 'lead', entity_id: id, after: { reason: erased.reason } });
  }
  async getPrivacySettings(): Promise<{ retention_months: number | null; set_by: string | null; set_at: string | null }> {
    const d = await this.store.get<{ retention_months: number; set_by: string; set_at: string }>(`${this.tp}/settings/privacy`).catch(() => null);
    return { retention_months: d?.retention_months ?? null, set_by: d?.set_by ?? null, set_at: d?.set_at ?? null };
  }
  async setRetentionMonths(months: number): Promise<void> {
    if (this.session.role !== 'admin') throw new Error('Only an admin sets the retention period.');
    if (!(Number.isInteger(months) && months >= 6 && months <= 120)) throw new Error('Retention must be 6 to 120 months.');
    const before = await this.store.get(`${this.tp}/settings/privacy`).catch(() => null);
    const next = { retention_months: months, tenant_id: this.session.tenantId, set_by: this.session.uid, set_at: this.clock() };
    await this.store.set(`${this.tp}/settings/privacy`, next);
    await this.server.audit({ action: 'settings.privacy', entity: 'settings', entity_id: 'privacy', before, after: next });
  }
  /** Closed leads (lost/disqualified) untouched for longer than the retention period, not yet erased. */
  async leadsPastRetention(): Promise<Lead[]> {
    const { retention_months } = await this.getPrivacySettings();
    if (!retention_months || !['manager', 'admin'].includes(this.session.role)) return [];
    return (await this.listLeads()).filter((l) => !l.erased && ['lost', 'disqualified'].includes(l.status) && monthsBetween(l.updated_at, this.clock()) >= retention_months);
  }

  async recordConsent(id: string, consent: Omit<Consent, 'recorded_at' | 'recorded_by'>): Promise<void> {
    const c: Consent = { ...consent, recorded_at: this.clock(), recorded_by: this.session.uid };
    await this.store.update(`${this.tp}/leads/${id}`, { consent: c, ...this.stamp() });
    await this.server.audit({ action: 'lead.consent', entity: 'lead', entity_id: id, after: c });
  }

  async changeStatus(id: string, to: LeadStatus, reason: string | null): Promise<void> {
    const lead = await this.getLead(id);
    if (!lead) throw new Error('Lead not found');
    if (lead.dispute_id) throw new Error('This lead is frozen by an open dispute case.');
    const history = [...(lead.status_history ?? [{ status: lead.status, at: lead.created_at, by: lead.created_by }]), { status: to, at: this.clock(), by: this.session.uid }];
    const patch = { ...transition(lead, to, this.session.role, reason), status_history: history, ...this.stamp() };
    await this.store.update(`${this.tp}/leads/${id}`, patch);
    await this.addActivity(id, 'status_changed', `Status ${lead.status} → ${to}${reason ? `: ${reason}` : ''}`, !['won', 'lost', 'disqualified'].includes(to));
    if (['won', 'lost', 'disqualified'].includes(to)) {
      const fus = await this.listFollowups(id);
      for (const fid of followupsToSuppress({ status: to }, fus)) await this.store.update(`${this.tp}/leads/${id}/followups/${fid}`, { status: 'suppressed', ...this.stamp() });
    }
    await this.server.audit({ action: 'lead.status', entity: 'lead', entity_id: id, before: { status: lead.status }, after: patch, reason });
  }

  async reassign(id: string, ownerUid: string, assigneeUids: string[]): Promise<void> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only managers can reassign leads.');
    const before = await this.getLead(id);
    if (before?.dispute_id) throw new Error('This lead is frozen by an open dispute case.');
    await this.store.update(`${this.tp}/leads/${id}`, { owner_uid: ownerUid, assignee_uids: assigneeUids, ...this.stamp() });
    const header = await this.store.get<QuoteHeader>(`${this.tp}/quotes/${id}`);
    if (header && this.store.mode === 'demo') await this.store.update(`${this.tp}/quotes/${id}`, { owner_uid: ownerUid, assignee_uids: assigneeUids });
    await this.server.audit({ action: 'lead.reassign', entity: 'lead', entity_id: id, before: { owner_uid: before?.owner_uid, assignee_uids: before?.assignee_uids }, after: { owner_uid: ownerUid, assignee_uids: assigneeUids } });
    const after = await this.store.get<Lead>(`${this.tp}/leads/${id}`);
    if (before && after) {
      await this.addActivity(id, 'assignment', `Owner ${before.owner_uid} → ${ownerUid}; team: ${assigneeUids.join(', ') || '—'}`, false);
      await this.server.onEvent({ type: 'lead_assign', before, after });
    }
  }

  // ---------- activities ----------
  async addActivity(leadId: string, kind: ActivityKind, summary: string, eligible: boolean, opts: { resolveMentions?: boolean } = {}): Promise<Activity> {
    const id = uuid();
    const mentions = opts.resolveMentions && summary.includes('@') ? parseMentions(summary, await this.listMembers()).filter((u) => u !== this.session.uid) : [];
    const a: Activity = { id, ...this.meta(), lead_id: leadId, kind, summary, occurred_at: this.clock(), eligible_for_followup: eligible, ...(mentions.length ? { mentions } : {}) };
    await this.store.create(`${this.tp}/leads/${leadId}/activities/${id}`, a);
    if (mentions.length) await this.server.onEvent({ type: 'activity', activity: a });
    if (eligible) {
      const fus = await this.listFollowups(leadId);
      for (const r of rebaseRoutine(fus, a.occurred_at, this.clock())) await this.store.update(`${this.tp}/leads/${leadId}/followups/${r.id}`, { ...r.patch, ...this.stamp() });
    }
    return a;
  }
  async listActivities(leadId: string): Promise<Activity[]> {
    await this.requireLead(leadId);
    return (await this.store.list<Activity>(`${this.tp}/leads/${leadId}/activities`)).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  }

  // ---------- follow-ups ----------
  async listFollowups(leadId: string): Promise<Followup[]> {
    await this.requireLead(leadId);
    return (await this.store.list<Followup>(`${this.tp}/leads/${leadId}/followups`)).sort((a, b) => a.due_at.localeCompare(b.due_at));
  }
  async listAllMyFollowups(): Promise<Array<Followup & { lead_name: string }>> {
    const leads = await this.listLeads();
    const out: Array<Followup & { lead_name: string }> = [];
    for (const l of leads) for (const f of await this.listFollowups(l.id)) out.push({ ...f, lead_name: l.customer_name });
    return out.sort((a, b) => a.due_at.localeCompare(b.due_at));
  }
  async scheduleFollowup(leadId: string, choice: FollowupChoice, note: string): Promise<Followup> {
    const lead = await this.getLead(leadId);
    if (!lead) throw new Error('Lead not found');
    if (['won', 'lost', 'disqualified'].includes(lead.status) && choice.kind === 'routine') throw new Error('Routine follow-ups are not scheduled for closed leads.');
    const acts = await this.listActivities(leadId);
    const base = acts.find((a) => a.eligible_for_followup);
    const p = planDue(base?.occurred_at ?? this.clock(), choice, this.clock());
    const id = uuid();
    const f: Followup = { id, ...this.meta(), lead_id: leadId, owner_uid: lead.owner_uid, status: 'scheduled', kind: p.kind, offset_days: p.offset_days, due_local_date: p.due_local_date, due_at: p.due_at, base_activity_id: base?.id ?? null, snoozed_from: null, note };
    await this.store.create(`${this.tp}/leads/${leadId}/followups/${id}`, f);
    await this.server.audit({ action: 'followup.schedule', entity: 'followup', entity_id: id, after: f });
    return f;
  }
  /** Removes a manual step: when a lead has no scheduled follow-up, book the routine 3-day call-back. */
  private async ensureNextStep(leadId: string, note: string): Promise<Followup | null> {
    const existing = await this.store.list<Followup>(`${this.tp}/leads/${leadId}/followups`);
    if (existing.some((f) => f.status === 'scheduled')) return null;
    const lead = await this.getLead(leadId);
    if (!lead || ['won', 'lost', 'disqualified'].includes(lead.status)) return null;
    return this.scheduleFollowup(leadId, { kind: 'routine', offsetDays: 3 }, note);
  }

  /** My action list for today: one most-urgent action per open lead I own. */
  async myNextActions(): Promise<NextAction[]> {
    const d = await this.crmData();
    return nextActions(d.leads.filter((l) => l.owner_uid === this.session.uid), d.followupsByLead, this.clock());
  }
  /** Team lead (manager/CSMO, admin, CFO): which reps need help first, and why. */
  async teamAttention(): Promise<RepAttention[]> {
    if (!['manager', 'admin', 'cfo'].includes(this.session.role)) throw new Error('Only managers see the team view.');
    const d = await this.crmData();
    return teamAttention(d.members, d.leads, d.followupsByLead, d.tasks, this.clock());
  }
  /** One tap for the team lead: give a rep a task listing every open lead of theirs that has no next step or is overdue. */
  async nudgeRep(uid: string): Promise<Task | null> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only managers can nudge a rep.');
    const d = await this.crmData();
    const acts = nextActions(d.leads.filter((l) => l.owner_uid === uid), d.followupsByLead, this.clock()).filter((a) => a.kind !== 'followup_today');
    const today = localDate(this.clock());
    const lateTasks = d.tasks.filter((tk) => tk.assignee_uid === uid && ['open', 'in_progress', 'rejected'].includes(tk.status) && tk.due_local_date < today);
    if (acts.length === 0 && lateTasks.length === 0) return null;
    // The task is written in the language of the person sending the nudge; it is ordinary user content.
    const reason: Record<string, string> = { followup_overdue: t('team.why.followupOverdue'), quoted_no_next_step: t('team.why.quotedNoNext'), no_next_step: t('team.why.noNext'), stale: t('team.why.stale', { n: STALE_DAYS }) };
    const checklist = [
      ...acts.map((a) => `${a.lead_name}: ${reason[a.kind]}`),
      ...lateTasks.map((tk) => t('team.why.lateTask', { title: tk.title, date: tk.due_local_date })),
    ].slice(0, 20);
    const title = acts.length && lateTasks.length ? t('team.nudgeTitle.both', { n: acts.length, m: lateTasks.length }) : acts.length ? t('team.nudgeTitle.leads', { n: acts.length }) : t('team.nudgeTitle.tasks', { m: lateTasks.length });
    return this.createTask({ title, assignee_uid: uid, due_local_date: tomorrow(this.clock()), priority: 'high', lead_id: null, checklist });
  }

  async completeFollowup(leadId: string, id: string, outcome: string): Promise<void> {
    await this.store.update(`${this.tp}/leads/${leadId}/followups/${id}`, { status: 'done', note: outcome, ...this.stamp() });
    await this.addActivity(leadId, 'followup_done', `Follow-up done: ${outcome}`, true);
    await this.server.audit({ action: 'followup.done', entity: 'followup', entity_id: id, after: { outcome } });
  }
  async snoozeFollowup(leadId: string, id: string, newDate: string): Promise<void> {
    const f = await this.store.get<Followup>(`${this.tp}/leads/${leadId}/followups/${id}`);
    if (!f) throw new Error('Follow-up not found');
    const patch = snooze(f, newDate, this.clock());
    await this.store.update(`${this.tp}/leads/${leadId}/followups/${id}`, { ...patch, ...this.stamp() });
    await this.server.audit({ action: 'followup.snooze', entity: 'followup', entity_id: id, before: { due: f.due_local_date }, after: patch });
  }
  runReminders(): Promise<ReminderRunResult> { return this.server.runReminders(); }
  async listNotifications(): Promise<Array<{ id: string; lead_id: string; followup_id: string; created_at: string; read_at: string | null }>> {
    return (await this.store.list<{ id: string; lead_id: string; followup_id: string; created_at: string; read_at: string | null; recipient_uid: string }>(`${this.tp}/notifications`, [{ field: 'recipient_uid', op: '==', value: this.session.uid }])).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  // ---------- surveys ----------
  async getSurvey(leadId: string): Promise<Survey | null> {
    await this.requireLead(leadId);
    const list = await this.store.list<Survey>(`${this.tp}/leads/${leadId}/surveys`);
    return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;
  }
  /** Always saves the draft first; external calls (PVGIS/OCR) happen only after a successful save. */
  async saveSurvey(s: Survey): Promise<Survey> {
    await this.requireLead(s.lead_id);
    const next = { ...s, updated_at: this.clock() };
    await this.store.set(`${this.tp}/leads/${s.lead_id}/surveys/${s.id}`, next);
    return next;
  }
  async completeSurvey(s: Survey): Promise<void> {
    await this.saveSurvey({ ...s, status: 'complete' });
    const lead = await this.getLead(s.lead_id);
    if (lead && ['new', 'qualified'].includes(lead.status)) await this.advanceTo(s.lead_id, 'surveyed');
    else await this.addActivity(s.lead_id, 'survey_saved', 'Survey updated', true);
  }

  /** Move an open lead forward along the pipeline (new → qualified → surveyed → quoted); never moves backwards or reopens. */
  private async advanceTo(leadId: string, target: 'surveyed' | 'quoted'): Promise<void> {
    const order: LeadStatus[] = ['new', 'qualified', 'surveyed', 'quoted'];
    const lead = await this.getLead(leadId);
    if (!lead) return;
    let idx = order.indexOf(lead.status);
    if (idx < 0) return; // negotiating / closed: leave as is
    while (idx < order.indexOf(target)) { idx++; await this.changeStatus(leadId, order[idx]!, null); }
  }

  // ---------- quotes ----------
  /** CFO finance assumptions (settings/finance); the labelled defaults until the CFO saves real values. */
  async getFinance(): Promise<{ finance: FinanceAssumptions; set: boolean; set_by: string | null; set_at: string | null }> {
    const d = await this.store.get<FinanceAssumptions & { set_by?: string; set_at?: string }>(`${this.tp}/settings/finance`).catch(() => null);
    if (!d) return { finance: DEFAULT_FINANCE, set: false, set_by: null, set_at: null };
    const { set_by, set_at, ...rest } = d as FinanceAssumptions & { set_by?: string; set_at?: string; tenant_id?: string };
    return { finance: { ...DEFAULT_FINANCE, ...rest, approvedDiscountVnd: 0 }, set: true, set_by: set_by ?? null, set_at: set_at ?? null };
  }
  async setFinance(p: Pick<FinanceAssumptions, 'years' | 'discountRatePct' | 'priceEscalationPct' | 'pvDegradationPctPerYear' | 'opexPctOfCapexPerYear' | 'opexEscalationPct' | 'contingencyPct' | 'assumedDaytimeLoadShare'> & { inverterReplacementYear: number | null }): Promise<void> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin can set finance assumptions.');
    const bad = (v: number, lo: number, hi: number) => !(Number.isFinite(v) && v >= lo && v <= hi);
    if (!Number.isInteger(p.years) || bad(p.years, 5, 30) || bad(p.discountRatePct, 0, 30) || bad(p.priceEscalationPct, -10, 20) || bad(p.pvDegradationPctPerYear, 0, 3)
      || bad(p.opexPctOfCapexPerYear, 0, 10) || bad(p.opexEscalationPct, -10, 20) || bad(p.contingencyPct, 0, 30) || bad(p.assumedDaytimeLoadShare, 0, 1)
      || (p.inverterReplacementYear !== null && (!Number.isInteger(p.inverterReplacementYear) || bad(p.inverterReplacementYear, 1, 30)))) throw new Error('A finance value is out of range.');
    const before = await this.store.get(`${this.tp}/settings/finance`).catch(() => null);
    const next = { ...p, tenant_id: this.session.tenantId, set_by: this.session.uid, set_at: this.clock() };
    await this.store.set(`${this.tp}/settings/finance`, next);
    await this.server.audit({ action: 'settings.finance', entity: 'settings', entity_id: 'finance', before, after: next });
  }

  async issueQuote(leadId: string, validityDays: number, finance?: FinanceAssumptions, discount: DiscountRequest | null = null): Promise<QuoteVersion> {
    const qv = await this.server.issueQuote(leadId, validityDays, finance ?? (await this.getFinance()).finance, discount);
    await this.advanceTo(leadId, 'quoted');
    await this.addActivity(leadId, 'quote_issued', `Quote ${qv.snapshot.report_id} issued (SHA-256 ${qv.content_hash.slice(0, 12)}…)`, true);
    await this.ensureNextStep(leadId, `Auto: call back about quote ${qv.snapshot.report_id}`);
    return qv;
  }
  async listQuoteVersions(leadId: string): Promise<QuoteVersion[]> {
    await this.requireLead(leadId);
    return (await this.store.list<QuoteVersion>(`${this.tp}/quotes/${leadId}/versions`)).sort((a, b) => b.snapshot.version - a.snapshot.version);
  }
  /** Grid emission factor used for avoided-CO2 figures: the admin's setting, else the official default. */
  async getGridFactor(): Promise<{ factor: GridFactor; set: boolean; set_by: string | null; set_at: string | null }> {
    const d = await this.store.get<GridFactor & { set_by?: string; set_at?: string }>(`${this.tp}/settings/esg`).catch(() => null);
    if (!d || validGridFactor(d)) return { factor: DEFAULT_GRID_FACTOR, set: false, set_by: null, set_at: null };
    return { factor: { tCo2PerMWh: d.tCo2PerMWh, year: d.year, source: d.source }, set: true, set_by: d.set_by ?? null, set_at: d.set_at ?? null };
  }
  async setGridFactor(f: GridFactor): Promise<void> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can change the emission factor.');
    const err = validGridFactor(f);
    if (err) throw new Error(err);
    const before = await this.store.get(`${this.tp}/settings/esg`).catch(() => null);
    const next = { tCo2PerMWh: f.tCo2PerMWh, year: f.year, source: f.source.trim(), tenant_id: this.session.tenantId, set_by: this.session.uid, set_at: this.clock() };
    await this.store.set(`${this.tp}/settings/esg`, next);
    await this.server.audit({ action: 'settings.esg', entity: 'settings', entity_id: 'esg', before, after: next });
  }
  async getCommercialPolicy(): Promise<CommercialPolicy | null> {
    return loadCommercialPolicy(this.store, this.session.tenantId);
  }
  /** CFO or admin: set the discount/margin thresholds above which a quote needs the CFO. */
  async setCommercialPolicy(p: { max_discount_pct: number; min_margin_pct: number }): Promise<CommercialPolicy> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin can set the commercial approval policy.');
    const issues = validatePolicy(p);
    if (issues.length) throw new Error(issues.join(' '));
    const before = await this.getCommercialPolicy();
    const now = this.clock();
    const next: CommercialPolicy = { max_discount_pct: p.max_discount_pct, min_margin_pct: p.min_margin_pct, version: now, demo: false, set_by: this.session.uid, set_at: now };
    await this.store.set(`${this.tp}/settings/commercial_policy`, next);
    await this.server.audit({ action: 'settings.commercial_policy', entity: 'settings', entity_id: 'commercial_policy', before, after: next });
    return next;
  }
  async listApprovals(): Promise<ApprovalRecord[]> {
    return this.store.list(`${this.tp}/approvals`);
  }
  async decideApproval(id: string, kind: 'commercial' | 'technical', approve: boolean, note: string): Promise<void> {
    const allowed = kind === 'commercial' ? 'cfo' : 'engineer';
    if (this.session.role !== allowed) throw new Error(`Only the ${allowed.toUpperCase()} can decide a ${kind} approval.`);
    if (note.trim().length < 3) throw new Error('A decision note is required.');
    const cur = await this.store.get<ApprovalRecord>(`${this.tp}/approvals/${id}`);
    if (!cur || cur.kind !== kind) throw new Error('Approval not found.');
    if (cur.status !== 'pending') throw new Error('This approval is already decided.');
    const patch = { status: approve ? 'approved' : 'rejected', decided_by: this.session.uid, decided_at: this.clock(), decision_note: note.trim(), ...this.stamp() };
    await this.store.update(`${this.tp}/approvals/${id}`, patch);
    await this.server.audit({ action: `approval.${patch.status}`, entity: 'approval', entity_id: id, after: patch });
  }

  // ---------- tasks ----------
  async listTasks(): Promise<Task[]> {
    let tasks: Task[];
    if (['manager', 'admin'].includes(this.session.role)) tasks = await this.store.list<Task>(`${this.tp}/tasks`);
    else {
      const [a, b] = await Promise.all([
        this.store.list<Task>(`${this.tp}/tasks`, [{ field: 'assignee_uid', op: '==', value: this.session.uid }]),
        this.store.list<Task>(`${this.tp}/tasks`, [{ field: 'creator_uid', op: '==', value: this.session.uid }]),
      ]);
      tasks = [...new Map([...a, ...b].map((t) => [t.id, t])).values()];
    }
    return tasks.sort((a, b) => a.due_local_date.localeCompare(b.due_local_date));
  }
  async createTask(p: { title: string; assignee_uid: string; due_local_date: string; priority: Task['priority']; lead_id: string | null; checklist: string[] }): Promise<Task> {
    if (p.title.trim().length < 3) throw new ValidationError({ title: 'tasks.errors.titleRequired' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.due_local_date)) throw new ValidationError({ due_local_date: 'tasks.errors.dueRequired' });
    if (!(await this.listMembers()).some((m) => m.uid === p.assignee_uid && m.active)) throw new ValidationError({ assignee_uid: 'tasks.errors.assigneeInactive' });
    const id = uuid();
    const t: Task = { id, ...this.meta(), lead_id: p.lead_id, title: p.title.trim(), creator_uid: this.session.uid, assignee_uid: p.assignee_uid, due_local_date: p.due_local_date, priority: p.priority, status: 'open', checklist: p.checklist.filter((c) => c.trim()).map((text) => ({ text: text.trim(), done: false })), evidence: [], acceptance_note: null, escalated: false };
    await this.store.create(`${this.tp}/tasks/${id}`, t);
    await this.server.audit({ action: 'task.create', entity: 'task', entity_id: id, after: t });
    if (t.lead_id) await this.addActivity(t.lead_id, 'task', `Task “${t.title}” assigned (due ${t.due_local_date})`, false).catch(() => undefined);
    await this.server.onEvent({ type: 'task_write', before: null, after: t });
    return t;
  }
  async moveTask(id: string, to: TaskStatus, note: string | null): Promise<void> {
    const t = await this.store.get<Task>(`${this.tp}/tasks/${id}`);
    if (!t) throw new Error('Task not found');
    this.notFrozen(t);
    const patch = { ...taskTransition(t, to, this.session.uid, note), ...this.stamp() };
    await this.store.update(`${this.tp}/tasks/${id}`, patch);
    await this.server.audit({ action: `task.${to}`, entity: 'task', entity_id: id, before: { status: t.status }, after: patch, reason: note });
    if (note && note.trim()) await this.writeComment(t, 'status', `${t.status} → ${to}: ${note.trim()}`);
    await this.server.onEvent({ type: 'task_write', before: t, after: { ...t, ...patch } as Task });
  }

  private notFrozen(t: Task) { if (t.dispute_id) throw new Error('This task is frozen by an open dispute case.'); }
  private canTouchTask(t: Task) { return ['manager', 'admin'].includes(this.session.role) || t.creator_uid === this.session.uid || t.assignee_uid === this.session.uid; }
  private async requireTask(id: string): Promise<Task> {
    const t = await this.store.get<Task>(`${this.tp}/tasks/${id}`).catch(() => null);
    if (!t || !this.canTouchTask(t)) throw new Error('Task not found or not accessible.');
    return t;
  }
  private async writeComment(t: Task, kind: TaskComment['kind'], body: string): Promise<TaskComment> {
    const mentions = body.includes('@') ? parseMentions(body, await this.listMembers()).filter((u) => u !== this.session.uid) : [];
    const id = uuid();
    const m = this.meta();
    const c: TaskComment = { id, tenant_id: m.tenant_id, task_id: t.id, author_uid: this.session.uid, kind, body, mentions, created_at: m.created_at, created_by: m.created_by, updated_at: m.updated_at, updated_by: m.updated_by, schema_version: 1 };
    await this.store.create(`${this.tp}/tasks/${t.id}/comments/${id}`, c);
    await this.server.onEvent({ type: 'task_comment', comment: c });
    return c;
  }
  /** Comment on a task; @Name mentions notify those members. */
  async addTaskComment(id: string, body: string): Promise<TaskComment> {
    const t = await this.requireTask(id);
    const text = body.trim();
    if (text.length < 1 || text.length > 4000) throw new ValidationError({ comment: 'tasks.errors.commentLength' });
    return this.writeComment(t, 'comment', text);
  }
  async listTaskComments(id: string): Promise<TaskComment[]> {
    await this.requireTask(id);
    return (await this.store.list<TaskComment>(`${this.tp}/tasks/${id}/comments`)).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  }
  /** Hand a task to someone else (creator, current assignee or a manager). A note is required; work restarts as open. */
  async reassignTask(id: string, newAssignee: string, note: string): Promise<void> {
    const t = await this.requireTask(id);
    this.notFrozen(t);
    if (!['open', 'in_progress', 'rejected'].includes(t.status)) throw new Error('Only open, in-progress or rejected tasks can be handed over.');
    if (newAssignee === t.assignee_uid) throw new Error('The task is already assigned to this person.');
    const members = await this.listMembers();
    const target = members.find((m) => m.uid === newAssignee && m.active);
    if (!target) throw new Error('The new assignee is not an active member.');
    if (note.trim().length < 3) throw new ValidationError({ handoff: 'tasks.errors.handoffNote' });
    const patch = { assignee_uid: newAssignee, status: 'open' as TaskStatus, ...this.stamp() };
    await this.store.update(`${this.tp}/tasks/${id}`, patch);
    await this.server.audit({ action: 'task.reassign', entity: 'task', entity_id: id, before: { assignee_uid: t.assignee_uid, status: t.status }, after: patch, reason: note.trim() });
    const from = members.find((m) => m.uid === t.assignee_uid)?.display_name ?? t.assignee_uid;
    await this.writeComment({ ...t, ...patch }, 'handoff', `Handed over from ${from} to ${target.display_name}: ${note.trim()}`);
    await this.server.onEvent({ type: 'task_write', before: t, after: { ...t, ...patch } });
  }

  // ---------- manager: move a person's work ----------
  /** What a bulk hand-over would move: open leads they own or help on, and their open tasks; frozen items are listed apart. */
  async workloadOf(uid: string): Promise<{ leads: Lead[]; tasks: Task[]; frozen: Array<{ type: 'lead' | 'task'; id: string; title: string }> }> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only managers can move work between people.');
    const leads = (await this.listLeads()).filter((l) => !['won', 'lost', 'disqualified'].includes(l.status) && (l.owner_uid === uid || l.assignee_uids.includes(uid)));
    const tasks = (await this.listTasks()).filter((t) => t.assignee_uid === uid && ['open', 'in_progress', 'rejected'].includes(t.status));
    const frozen = [...leads.filter((l) => l.dispute_id).map((l) => ({ type: 'lead' as const, id: l.id, title: l.customer_name })), ...tasks.filter((t) => t.dispute_id).map((t) => ({ type: 'task' as const, id: t.id, title: t.title }))];
    return { leads: leads.filter((l) => !l.dispute_id), tasks: tasks.filter((t) => !t.dispute_id), frozen };
  }

  /**
   * Manager/admin: hand over all of one person's open leads and tasks to another active member
   * (e.g. leave or departure). Items frozen by a dispute stay put and are reported. Each move is audited and notified.
   */
  async reassignAllFrom(fromUid: string, toUid: string, note: string, what: { leads: boolean; tasks: boolean } = { leads: true, tasks: true }): Promise<{ leadsMoved: number; tasksMoved: number; skippedFrozen: number }> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only managers can move work between people.');
    if (fromUid === toUid) throw new Error('Choose a different person to receive the work.');
    if (note.trim().length < 3) throw new ValidationError({ handoff: 'tasks.errors.handoffNote' });
    const members = await this.listMembers();
    const target = members.find((m) => m.uid === toUid && m.active);
    if (!target) throw new Error('The person receiving the work must be an active member.');
    if (!members.some((m) => m.uid === fromUid)) throw new Error('Unknown member.');
    const w = await this.workloadOf(fromUid);
    let leadsMoved = 0; let tasksMoved = 0;
    if (what.leads) {
      for (const l of w.leads) {
        const owner = l.owner_uid === fromUid ? toUid : l.owner_uid;
        const team = [...new Set(l.assignee_uids.map((u) => (u === fromUid ? toUid : u)))].filter((u) => u !== owner);
        await this.reassign(l.id, owner, team);
        leadsMoved++;
      }
    }
    if (what.tasks) {
      for (const t of w.tasks) { await this.reassignTask(t.id, toUid, note); tasksMoved++; }
    }
    await this.server.audit({ action: 'work.reassign_all', entity: 'member', entity_id: fromUid, after: { to: toUid, leadsMoved, tasksMoved, skippedFrozen: w.frozen.length }, reason: note.trim() });
    return { leadsMoved, tasksMoved, skippedFrozen: w.frozen.length };
  }

  // ---------- document sync ----------
  async syncDocuments(leadId: string): Promise<DocSyncResult> {
    await this.requireLead(leadId);
    return this.server.syncDocuments(leadId);
  }
  async getStorageSettings(): Promise<DocumentStorageSettings> {
    return loadStorageSettings(this.store, this.session.tenantId);
  }
  /** Admin only: choose where documents are filed. Only simulated adapters exist until real OAuth is set up. */
  async setStorageSettings(next: { provider: DocumentStorageSettings['provider']; root_folder_name: string }): Promise<void> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can change document storage.');
    const root = next.root_folder_name.trim();
    if (root.length < 2 || root.length > 80) throw new Error('Root folder name must be 2 to 80 characters.');
    const before = await this.getStorageSettings();
    const after: DocumentStorageSettings = { provider: next.provider, simulated: true, root_folder_name: root };
    await this.store.set(`${this.tp}/settings/document_storage`, after);
    await this.server.audit({ action: 'settings.document_storage', entity: 'settings', entity_id: 'document_storage', before, after });
  }
  async listDocSync(leadId: string): Promise<DocSyncRecord[]> {
    await this.requireLead(leadId);
    return (await this.store.list<DocSyncRecord>(`${this.tp}/leads/${leadId}/doc_sync`)).sort((a, b) => a.path.join('/').localeCompare(b.path.join('/')) || a.name.localeCompare(b.name));
  }

  // ---------- disputes ----------
  /** Raise a dispute on a task or lead you are a party to; its evidence is frozen and hashed. */
  async raiseDispute(subject: { type: 'task' | 'lead'; id: string }, reason: string): Promise<Dispute> {
    const now = this.clock();
    let parties: string[];
    let evidence: unknown;
    let title: string;
    if (subject.type === 'task') {
      const t = await this.requireTask(subject.id);
      if (t.dispute_id) throw new Error('A dispute is already open on this task.');
      parties = [t.creator_uid, t.assignee_uid, this.session.uid];
      const comments = await this.listTaskComments(t.id);
      evidence = { task: { id: t.id, title: t.title, status: t.status, creator_uid: t.creator_uid, assignee_uid: t.assignee_uid, due_local_date: t.due_local_date, checklist: t.checklist, evidence: t.evidence, acceptance_note: t.acceptance_note }, comments: comments.map((c) => ({ id: c.id, author_uid: c.author_uid, kind: c.kind, body: c.body, created_at: c.created_at })) };
      title = t.title;
    } else {
      const l = await this.requireLead(subject.id);
      if (l.dispute_id) throw new Error('A dispute is already open on this lead.');
      parties = [l.owner_uid, ...l.assignee_uids, this.session.uid];
      const acts = await this.listActivities(l.id);
      evidence = { lead: { id: l.id, status: l.status, owner_uid: l.owner_uid, assignee_uids: l.assignee_uids, status_history: l.status_history ?? [], lost_reason: l.lost_reason, disqualification_reason: l.disqualification_reason }, activities: acts.map((a) => ({ id: a.id, kind: a.kind, summary: a.summary, occurred_at: a.occurred_at, created_by: a.created_by })) };
      title = l.customer_name;
    }
    const d = await openDispute({ id: uuid(), tenant_id: this.session.tenantId, subject: { ...subject, title }, parties, raised_by: this.session.uid, reason, evidence, now });
    await this.store.create(`${this.tp}/disputes/${d.id}`, d);
    const path = subject.type === 'task' ? `${this.tp}/tasks/${subject.id}` : `${this.tp}/leads/${subject.id}`;
    await this.store.update(path, { dispute_id: d.id, ...this.stamp() });
    await this.server.audit({ action: 'dispute.open', entity: 'dispute', entity_id: d.id, after: { subject: d.subject, evidence_hash: d.evidence_hash }, reason: d.reason });
    await this.server.onEvent({ type: 'dispute', before: null, after: d });
    return d;
  }
  async listDisputes(): Promise<Dispute[]> {
    const all = await this.store.list<Dispute>(`${this.tp}/disputes`).catch(async () => {
      const [a, b, c] = await Promise.all([
        this.store.list<Dispute>(`${this.tp}/disputes`, [{ field: 'parties', op: 'array-contains', value: this.session.uid }]),
        this.store.list<Dispute>(`${this.tp}/disputes`, [{ field: 'reviewer_uid', op: '==', value: this.session.uid }]),
        this.store.list<Dispute>(`${this.tp}/disputes`, [{ field: 'appeal_reviewer_uid', op: '==', value: this.session.uid }]),
      ]);
      return [...new Map([...a, ...b, ...c].map((d) => [d.id, d])).values()];
    });
    const mine = ['manager', 'admin'].includes(this.session.role) ? all : all.filter((d) => d.parties.includes(this.session.uid) || d.reviewer_uid === this.session.uid || d.appeal_reviewer_uid === this.session.uid);
    return mine.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }
  private async getDispute(id: string): Promise<Dispute> {
    const d = (await this.listDisputes()).find((x) => x.id === id);
    if (!d) throw new Error('Dispute not found or not accessible.');
    return d;
  }
  private async applyDispute(d: Dispute, patch: Partial<Dispute>, action: string): Promise<Dispute> {
    await this.store.update(`${this.tp}/disputes/${d.id}`, patch);
    const next = { ...d, ...patch } as Dispute;
    if (!isActiveDispute(next)) {
      const path = d.subject.type === 'task' ? `${this.tp}/tasks/${d.subject.id}` : `${this.tp}/leads/${d.subject.id}`;
      await this.store.update(path, { dispute_id: null, ...this.stamp() });
    }
    await this.server.audit({ action: `dispute.${action}`, entity: 'dispute', entity_id: d.id, before: { status: d.status }, after: { status: next.status, reviewer_uid: next.reviewer_uid, appeal_reviewer_uid: next.appeal_reviewer_uid } });
    await this.server.onEvent({ type: 'dispute', before: d, after: next });
    return next;
  }
  async assignDisputeReviewer(id: string, reviewerUid: string): Promise<void> {
    const d = await this.getDispute(id);
    if (!(await this.listMembers()).some((m) => m.uid === reviewerUid && m.active)) throw new Error('The reviewer must be an active member.');
    await this.applyDispute(d, assignReviewer(d, reviewerUid, this.session, this.clock()), 'assign');
  }
  async decideDispute(id: string, outcome: DisputeOutcome, note: string): Promise<void> {
    const d = await this.getDispute(id);
    await this.applyDispute(d, decide(d, outcome, note, this.session, this.clock()), 'decide');
  }
  async appealDispute(id: string, reason: string): Promise<void> {
    const d = await this.getDispute(id);
    await this.applyDispute(d, appealCase(d, reason, this.session, this.clock()), 'appeal');
  }
  async closeDispute(id: string): Promise<void> {
    const d = await this.getDispute(id);
    await this.applyDispute(d, closeCase(d, this.session, this.clock()), 'close');
  }

  // ---------- inbox & notifications ----------
  async inbox(): Promise<{ tasks: ReturnType<typeof bucketByDue<Task>>; awaitingMyReview: Task[]; followups: ReturnType<typeof bucketByDue<Followup & { lead_name: string }>>; notifications: NotificationRecord[]; unread: number }> {
    const now = this.clock();
    const tasks = (await this.listTasks()).filter((t) => t.assignee_uid === this.session.uid && openTask(t) && t.status !== 'submitted');
    const review = (await this.listTasks()).filter((t) => t.creator_uid === this.session.uid && t.assignee_uid !== this.session.uid && t.status === 'submitted');
    const fus = (await this.listAllMyFollowups()).filter((f) => f.status === 'scheduled' && f.owner_uid === this.session.uid);
    const notes = await this.listNotifications() as unknown as NotificationRecord[];
    return { tasks: bucketByDue(tasks, (t) => t.due_local_date, now), awaitingMyReview: review, followups: bucketByDue(fus, (f) => f.due_local_date, now), notifications: notes, unread: notes.filter((n) => !n.read_at).length };
  }
  async markNotificationRead(id: string): Promise<void> {
    const n = await this.store.get<NotificationRecord>(`${this.tp}/notifications/${id}`).catch(() => null);
    if (!n || n.recipient_uid !== this.session.uid) throw new Error('Notification not found.');
    await this.store.update(`${this.tp}/notifications/${id}`, { read_at: this.clock() });
  }

  /** Data for the pipeline board and KPI dashboard: only leads this user can see, quote headers read per lead. */
  async crmData(): Promise<{ leads: Lead[]; quotes: Map<string, QuoteHeader>; followupsByLead: Map<string, Followup[]>; followups: Followup[]; tasks: Task[]; members: Member[] }> {
    const leads = await this.listLeads();
    const quotes = new Map<string, QuoteHeader>();
    const followupsByLead = new Map<string, Followup[]>();
    for (const l of leads) {
      const q = await this.store.get<QuoteHeader>(`${this.tp}/quotes/${l.id}`).catch(() => null);
      if (q) quotes.set(l.id, q);
      followupsByLead.set(l.id, await this.store.list<Followup>(`${this.tp}/leads/${l.id}/followups`));
    }
    return { leads, quotes, followupsByLead, followups: [...followupsByLead.values()].flat(), tasks: await this.listTasks(), members: await this.listMembers() };
  }

  /** Managers see the channel outbox (simulated Telegram/Zalo messages in DEMO). */
  async listOutbox(): Promise<OutboxMessage[]> {
    if (!['manager', 'admin'].includes(this.session.role)) return [];
    return (await this.store.list<OutboxMessage>(`${this.tp}/outbox`)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  dispatchOutbox(): Promise<DispatchResult> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only managers deliver the outbox manually.');
    return this.server.dispatchOutbox();
  }
  async addEvidence(id: string, note: string): Promise<void> {
    const t = await this.store.get<Task>(`${this.tp}/tasks/${id}`);
    if (!t) throw new Error('Task not found');
    if (t.assignee_uid !== this.session.uid) throw new Error('Only the assignee adds evidence.');
    this.notFrozen(t);
    if (note.trim().length < 3) throw new ValidationError({ evidence: 'tasks.errors.evidenceRequired' });
    const evidence = [...t.evidence, { attachment_id: null, note: note.trim(), added_by: this.session.uid, added_at: this.clock() }];
    await this.store.update(`${this.tp}/tasks/${id}`, { evidence, ...this.stamp() });
    await this.server.audit({ action: 'task.evidence', entity: 'task', entity_id: id, after: { note } });
  }
  async toggleChecklist(id: string, index: number): Promise<void> {
    const t = await this.store.get<Task>(`${this.tp}/tasks/${id}`);
    if (!t) throw new Error('Task not found');
    this.notFrozen(t);
    const checklist = t.checklist.map((c, i) => (i === index ? { ...c, done: !c.done } : c));
    await this.store.update(`${this.tp}/tasks/${id}`, { checklist, ...this.stamp() });
  }

  // ---------- catalog, pricebooks, tariffs ----------
  listCatalog(): Promise<CatalogDoc[]> { return this.store.list<CatalogDoc>(`${this.tp}/catalog`); }
  async saveCatalog(items: CatalogDoc[]): Promise<void> {
    if (!['engineer', 'cfo', 'admin'].includes(this.session.role)) throw new Error('Only engineers, CFO or admins manage the catalog.');
    for (const it of items) await this.store.set(`${this.tp}/catalog/${it.sku}`, it);
    await this.server.audit({ action: 'catalog.import', entity: 'catalog', entity_id: items.map((i) => i.sku).join(','), after: { count: items.length } });
  }
  listPricebooks(): Promise<PricebookDoc[]> { return this.store.list<PricebookDoc>(`${this.tp}/pricebooks`); }
  async savePricebookDraft(pb: Pricebook): Promise<void> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin manages pricebooks.');
    const docId = `${pb.id}@${pb.version}`;
    const existing = await this.store.get<PricebookDoc>(`${this.tp}/pricebooks/${docId}`);
    if (existing && existing.status !== 'draft') throw new Error('An approved or retired pricebook version cannot be changed. Import a new version.');
    await this.store.set(`${this.tp}/pricebooks/${docId}`, { ...pb, status: 'draft', approvedBy: null, approvalTimestamp: null, ...this.meta() });
    await this.server.audit({ action: 'pricebook.draft', entity: 'pricebook', entity_id: docId, after: { items: pb.items.length } });
  }
  async approvePricebook(docId: string): Promise<void> {
    if (this.session.role !== 'cfo') throw new Error('Only the CFO approves pricebooks.');
    const patch = { status: 'approved', approvedBy: this.session.uid, approvalTimestamp: this.clock(), ...this.stamp() };
    await this.store.update(`${this.tp}/pricebooks/${docId}`, patch);
    await this.server.audit({ action: 'pricebook.approve', entity: 'pricebook', entity_id: docId, after: patch });
  }
  async retirePricebook(docId: string): Promise<void> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin retires pricebooks.');
    await this.store.update(`${this.tp}/pricebooks/${docId}`, { status: 'retired', ...this.stamp() });
    await this.server.audit({ action: 'pricebook.retire', entity: 'pricebook', entity_id: docId });
  }
  listTariffs(): Promise<TariffDoc[]> { return this.store.list<TariffDoc>(`${this.tp}/tariffs`); }
  /** Load the official EVN tariff set (Decision 2892/QĐ-BCT), unreviewed. Existing documents are never overwritten. */
  async loadEvnTariffs(): Promise<{ added: number; kept: number }> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin can load tariffs.');
    const { evnTariffs } = await import('../fixtures/evnTariffs');
    const have = new Set((await this.listTariffs()).map((d) => d.id));
    let added = 0; let kept = 0;
    for (const x of evnTariffs()) {
      if (have.has(x.tariff.id)) { kept++; continue; }
      const doc: TariffDoc = { tenant_id: this.session.tenantId, id: x.tariff.id, tariff: x.tariff, family: x.family, item: x.item, wholesale: x.wholesale, label_vi: x.label_vi, label_en: x.label_en, reviewed_at: null };
      await this.store.set(`${this.tp}/tariffs/${doc.id}`, doc);
      added++;
    }
    await this.server.audit({ action: 'tariff.load', entity: 'tariff', entity_id: 'EVN-2892', after: { added, kept } });
    return { added, kept };
  }
  /** The CFO confirms a tariff against the official decision (and VAT) before it may price a quote. */
  async reviewTariff(id: string): Promise<void> {
    if (this.session.role !== 'cfo') throw new Error('Only the CFO can confirm a tariff.');
    const cur = await this.store.get<TariffDoc>(`${this.tp}/tariffs/${id}`);
    if (!cur) throw new Error('Tariff not found.');
    if (cur.tariff.demo) throw new Error('A DEMO tariff cannot be confirmed.');
    const next: TariffDoc = { ...cur, tariff: { ...cur.tariff, reviewedBy: `${this.session.displayName} (${this.session.uid})` }, reviewed_at: this.clock() };
    await this.store.set(`${this.tp}/tariffs/${id}`, next);
    await this.server.audit({ action: 'tariff.review', entity: 'tariff', entity_id: id, after: { reviewedBy: next.tariff.reviewedBy } });
  }

  // ---------- backup (Spark plan has no managed backup) ----------
  /** Admin: a full JSON copy of the company's data, to keep somewhere safe. The download is recorded in the audit log. */
  async exportAll(): Promise<{ format: 'sae-backup-v1'; tenant_id: string; exported_at: string; exported_by: string; collections: Record<string, unknown[]> }> {
    if (this.session.role !== 'admin') throw new Error('Only an admin can download a full backup.');
    const tp = this.tp;
    const top = ['members', 'invites', 'leads', 'quotes', 'approvals', 'tasks', 'disputes', 'pricebooks', 'catalog', 'tariffs', 'install_prices', 'quality_issues', 'customer_feedback', 'training_records', 'settings', 'audit_events'];
    const collections: Record<string, unknown[]> = {};
    for (const c of top) collections[c] = await this.store.list(`${tp}/${c}`).catch(() => []);
    const leadIds = (collections.leads as Lead[]).map((l) => l.id);
    for (const sub of ['activities', 'followups', 'surveys']) {
      const all: unknown[] = [];
      for (const id of leadIds) for (const d of await this.store.list(`${tp}/leads/${id}/${sub}`).catch(() => [])) all.push({ lead_id: id, ...(d as object) });
      collections[`leads/*/${sub}`] = all;
    }
    const versions: unknown[] = [];
    for (const q of collections.quotes as QuoteHeader[]) versions.push(...await this.store.list(`${tp}/quotes/${q.id}/versions`).catch(() => []));
    collections['quotes/*/versions'] = versions;
    const comments: unknown[] = [];
    for (const tk of collections.tasks as Task[]) for (const c of await this.store.list(`${tp}/tasks/${tk.id}/comments`).catch(() => [])) comments.push({ task_id: tk.id, ...(c as object) });
    collections['tasks/*/comments'] = comments;
    const out = { format: 'sae-backup-v1' as const, tenant_id: this.session.tenantId, exported_at: this.clock(), exported_by: this.session.uid, collections };
    await this.server.audit({ action: 'backup.export', entity: 'tenant', entity_id: this.session.tenantId, after: Object.fromEntries(Object.entries(collections).map(([k, v]) => [k, v.length])) });
    return out;
  }

  // ---------- access log ----------
  /** Recorded once per browser session after sign-in (ISO/IEC 27001 A.8.15 logging, access reviews). */
  async recordSignIn(): Promise<void> {
    await this.server.audit({ action: 'auth.signin', entity: 'member', entity_id: this.session.uid });
  }
  /** Manager/admin: the latest sign-in of each member, from the audit log. */
  async lastSignIns(): Promise<Record<string, string>> {
    if (!['manager', 'admin'].includes(this.session.role)) return {};
    const out: Record<string, string> = {};
    for (const e of await this.listAudit()) if (e.action === 'auth.signin' && !out[e.actor_uid]) out[e.actor_uid] = e.at;
    return out;
  }

  // ---------- training record (role guide read) ----------
  async acknowledgeGuide(version: string): Promise<void> {
    await this.store.set(`${this.tp}/training_records/${this.session.uid}`, { uid: this.session.uid, tenant_id: this.session.tenantId, role: this.session.role, guide_version: version, acknowledged_at: this.clock() });
  }
  async listTrainingRecords(): Promise<Array<{ uid: string; role: string; guide_version: string; acknowledged_at: string }>> {
    return this.store.list(`${this.tp}/training_records`);
  }

  async listTrainingSessions(): Promise<TrainingSession[]> { return (await this.store.list<TrainingSession>(`${this.tp}/training_sessions`)).sort((a, b) => b.held_on.localeCompare(a.held_on)); }
  /** Manager/admin records that a member was trained on a topic, by whom, and the result (ISO 9001 7.2 evidence). */
  async recordTraining(p: { member_uid: string; topic: string; trainer: string; held_on: string; result: TrainingSession['result']; note: string }): Promise<TrainingSession> {
    if (!['manager', 'admin'].includes(this.session.role)) throw new Error('Only a manager or an admin records training.');
    if (p.topic.trim().length < 3 || p.trainer.trim().length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(p.held_on)) throw new Error('Give the topic, the trainer and the date.');
    const r: TrainingSession = { id: uuid(), tenant_id: this.session.tenantId, member_uid: p.member_uid, topic: p.topic.trim(), trainer: p.trainer.trim(), held_on: p.held_on, result: p.result, note: p.note.trim(), created_at: this.clock(), created_by: this.session.uid };
    await this.store.create(`${this.tp}/training_sessions/${r.id}`, r);
    await this.server.audit({ action: 'training.record', entity: 'member', entity_id: p.member_uid, after: { topic: r.topic, result: r.result } });
    return r;
  }

  /** Admin/manager setup checklist: what still stands between the app and real quoting, with where to fix it. */
  async setupChecklist(): Promise<Array<{ key: string; done: boolean; count: number | null; path: string }>> {
    const [tariffs, installs, pbs, catalog, finance, policy, privacy, members, training, invites, issues] = await Promise.all([
      this.listTariffs(), this.listInstallPrices().catch(() => []), this.listPricebooks(), this.listCatalog(), this.getFinance(), this.getCommercialPolicy(),
      this.getPrivacySettings(), this.listMembers(), this.listTrainingRecords().catch(() => []), this.listInvites(), this.listQualityIssues().catch(() => []),
    ]);
    const today = this.clock().slice(0, 10);
    const unreviewedTariffs = tariffs.filter((x) => !x.wholesale && !x.tariff.demo && !x.tariff.reviewedBy).length;
    const unreviewedInstall = installs.filter((x) => !x.reviewed_by).length;
    const realPb = pbs.some((p) => p.status === 'approved' && !p.demo);
    const realCatalog = catalog.filter((c) => c.approved && c.spec && !c.spec.demo).length;
    const active = members.filter((m) => m.active);
    const trained = new Set(training.map((r) => r.uid));
    const untrained = active.filter((m) => !trained.has(m.uid)).length;
    const pendingInvites = invites.filter((i) => !i.accepted_uid).length;
    const overdueIssues = issues.filter((i) => i.status !== 'closed' && i.due_local_date < today).length;
    const pastRetention = privacy.retention_months !== null ? (await this.leadsPastRetention().catch(() => [])).length : 0;
    const suppliers = await this.listSuppliers().catch(() => []);
    const supplierDue = suppliers.filter((s) => s.next_review_local_date < today).length;
    const lastBackup = (await this.listAudit().catch(() => [])).find((e) => e.action === 'backup.export')?.at ?? null;
    const backupFresh = lastBackup !== null && Date.parse(this.clock()) - Date.parse(lastBackup) <= 7 * 86_400_000;
    return [
      { key: 'invites', done: pendingInvites === 0, count: pendingInvites, path: '/team' },
      { key: 'training', done: untrained === 0, count: untrained, path: '/team' },
      { key: 'tariffs', done: tariffs.length > 0 && unreviewedTariffs === 0, count: unreviewedTariffs, path: '/data' },
      { key: 'install', done: installs.length > 0 && unreviewedInstall === 0, count: unreviewedInstall, path: '/data' },
      { key: 'catalog', done: realCatalog > 0, count: null, path: '/data' },
      { key: 'pricebook', done: realPb, count: null, path: '/data' },
      { key: 'finance', done: finance.set, count: null, path: '/data' },
      { key: 'policy', done: !!policy, count: null, path: '/data' },
      { key: 'retention', done: privacy.retention_months !== null && pastRetention === 0, count: pastRetention || null, path: '/data' },
      { key: 'suppliers', done: suppliers.length > 0 && supplierDue === 0, count: supplierDue || null, path: '/quality' },
      { key: 'backup', done: backupFresh, count: null, path: '/data' },
      { key: 'quality', done: overdueIssues === 0, count: overdueIssues, path: '/quality' },
    ];
  }

  // ---------- quality: issues, corrective action, customer feedback ----------
  async listQualityIssues(): Promise<QualityIssue[]> { return (await this.store.list<QualityIssue>(`${this.tp}/quality_issues`)).sort((a, b) => b.created_at.localeCompare(a.created_at)); }
  async raiseQualityIssue(p: { kind: QualityKind; severity: QualitySeverity; title: string; description: string; lead_id: string | null; owner_uid: string; due_local_date: string }): Promise<QualityIssue> {
    const err = validateNewIssue(p);
    if (err) throw new QualityError(err);
    if (p.lead_id) await this.requireLead(p.lead_id);
    const id = uuid();
    const issue: QualityIssue = { id, ...this.meta(), kind: p.kind, severity: p.severity, title: p.title.trim(), description: p.description.trim(), lead_id: p.lead_id, owner_uid: p.owner_uid, due_local_date: p.due_local_date, status: 'open', root_cause: null, corrective_action: null, action_by: null, action_at: null, verification: null, history: [{ at: this.clock(), by: this.session.uid, action: 'raised', note: null }] };
    await this.store.create(`${this.tp}/quality_issues/${id}`, issue);
    if (p.lead_id && this.session.role !== 'cfo') await this.addActivity(p.lead_id, 'note', `Quality issue raised: ${issue.title}`, false);
    await this.server.audit({ action: 'quality.raise', entity: 'quality_issue', entity_id: id, after: { kind: p.kind, severity: p.severity } });
    return issue;
  }
  async recordQualityAction(id: string, rootCause: string, action: string): Promise<void> {
    const i = await this.store.get<QualityIssue>(`${this.tp}/quality_issues/${id}`);
    if (!i) throw new QualityError('Issue not found.');
    const err = canRecordAction(i, this.session.uid, ['manager', 'admin'].includes(this.session.role));
    if (err) throw new QualityError(err);
    if (rootCause.trim().length < 5 || action.trim().length < 5) throw new QualityError('Write the root cause and the corrective action.');
    await this.store.update(`${this.tp}/quality_issues/${id}`, { status: 'action', root_cause: rootCause.trim(), corrective_action: action.trim(), action_by: this.session.uid, action_at: this.clock(), history: [...i.history, { at: this.clock(), by: this.session.uid, action: 'action_recorded', note: null }], ...this.stamp() });
    await this.server.audit({ action: 'quality.action', entity: 'quality_issue', entity_id: id });
  }
  /** Effective: the issue closes. Not effective: it goes back to open for a new root cause and action. */
  async verifyQualityAction(id: string, effective: boolean, note: string): Promise<void> {
    const i = await this.store.get<QualityIssue>(`${this.tp}/quality_issues/${id}`);
    if (!i) throw new QualityError('Issue not found.');
    const err = canVerify(i, this.session.uid, ['manager', 'admin'].includes(this.session.role));
    if (err) throw new QualityError(err);
    if (note.trim().length < 3) throw new QualityError('Say what you checked.');
    const h = [...i.history, { at: this.clock(), by: this.session.uid, action: effective ? 'verified_effective' : 'verified_not_effective', note: note.trim() }];
    const patch = effective
      ? { status: 'closed', verification: { by: this.session.uid, at: this.clock(), effective: true, note: note.trim() }, history: h }
      : { status: 'open', root_cause: null, corrective_action: null, action_by: null, action_at: null, history: h };
    await this.store.update(`${this.tp}/quality_issues/${id}`, { ...patch, ...this.stamp() });
    await this.server.audit({ action: 'quality.verify', entity: 'quality_issue', entity_id: id, after: { effective } });
  }
  async listFeedback(): Promise<CustomerFeedback[]> { return this.store.list<CustomerFeedback>(`${this.tp}/customer_feedback`); }
  async addFeedback(leadId: string, stage: CustomerFeedback['stage'], score: number, comment: string): Promise<CustomerFeedback> {
    await this.requireLead(leadId);
    if (!(Number.isInteger(score) && score >= 1 && score <= 5)) throw new QualityError('Score must be 1 to 5.');
    const f: CustomerFeedback = { id: uuid(), tenant_id: this.session.tenantId, lead_id: leadId, stage, score: score as CustomerFeedback['score'], comment: comment.trim(), created_at: this.clock(), created_by: this.session.uid };
    await this.store.create(`${this.tp}/customer_feedback/${f.id}`, f);
    if (this.session.role !== 'cfo') await this.addActivity(leadId, 'note', `Customer satisfaction ${score}/5${f.comment ? `: ${f.comment}` : ''}`, false);
    return f;
  }

  // ---------- suppliers ----------
  async listSuppliers(): Promise<Supplier[]> { return (await this.store.list<Supplier>(`${this.tp}/suppliers`)).sort((a, b) => a.name.localeCompare(b.name)); }
  async saveSupplierEvaluation(p: { id: string | null; name: string; category: SupplierCategory; scope: string; status: SupplierStatus; scores: SupplierScores; note: string; next_review_local_date: string }): Promise<void> {
    if (!['cfo', 'engineer', 'manager', 'admin'].includes(this.session.role)) throw new QualityError('Only the CFO, engineers, managers or admins evaluate suppliers.');
    const err = validateSupplier(p);
    if (err) throw new QualityError(err);
    const now = this.clock();
    const entry = { at: now, by: this.session.uid, status: p.status, scores: { ...p.scores }, note: p.note.trim() };
    if (p.id) {
      const cur = await this.store.get<Supplier>(`${this.tp}/suppliers/${p.id}`);
      if (!cur) throw new QualityError('Supplier not found.');
      await this.store.update(`${this.tp}/suppliers/${p.id}`, { name: p.name.trim(), category: p.category, scope: p.scope.trim(), status: p.status, scores: entry.scores, note: entry.note, evaluated_at: now, evaluated_by: this.session.uid, next_review_local_date: p.next_review_local_date, history: [...cur.history, entry], ...this.stamp() });
    } else {
      const id = uuid();
      const s: Supplier = { id, ...this.meta(), name: p.name.trim(), category: p.category, scope: p.scope.trim(), status: p.status, scores: entry.scores, note: entry.note, evaluated_at: now, evaluated_by: this.session.uid, next_review_local_date: p.next_review_local_date, history: [entry] };
      await this.store.create(`${this.tp}/suppliers/${id}`, s);
    }
    await this.server.audit({ action: 'supplier.evaluate', entity: 'supplier', entity_id: p.id ?? p.name, after: { status: p.status, scores: p.scores } });
  }

  // ---------- management review ----------
  async listManagementReviews(): Promise<ManagementReview[]> { return (await this.store.list<ManagementReview>(`${this.tp}/management_reviews`)).sort((a, b) => b.held_on.localeCompare(a.held_on)); }
  /** Freeze today's figures, record conclusions, and open one improvement item per action line. */
  async recordManagementReview(p: { held_on: string; attendees: string; conclusions: string; actions: Array<{ title: string; owner_uid: string; due_local_date: string }> }): Promise<ManagementReview> {
    if (!['manager', 'admin', 'cfo'].includes(this.session.role)) throw new QualityError('Only managers, the CFO or admins record a management review.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.held_on)) throw new QualityError('Give the review date.');
    if (p.attendees.trim().length < 3 || p.conclusions.trim().length < 10) throw new QualityError('Write who attended and the conclusions.');
    const d = await this.crmData();
    const k = computeKpis(d.leads, d.quotes, d.followups, d.tasks, this.clock());
    const q = qualityKpis(await this.listQualityIssues(), await this.listFeedback(), this.clock().slice(0, 10));
    const gf = await this.getGridFactor();
    const esg = portfolioEsg(d.leads.flatMap((l) => { const h = d.quotes.get(l.id); return h?.latest_esg && !h.demo ? [{ ...h.latest_esg, won: l.status === 'won' }] : []; }), gf.factor);
    const sup = await this.listSuppliers();
    const inputs: ManagementReview['inputs'] = {
      leads: k.leads, open_leads: k.open, won: k.won, lost: k.lost, win_rate_pct: k.winRatePct === null ? null : Math.round(k.winRatePct * 100),
      quoted_value_vnd: k.quotedValueVnd, overdue_followups: k.overdueFollowups, overdue_tasks: k.overdueTasks,
      quality_open: q.open, quality_overdue: q.overdue, complaints: q.complaints, quality_closed: q.closed, ineffective_actions: q.ineffective,
      satisfaction_avg: q.avgScore, satisfied_pct: q.satisfiedPct, feedback_count: q.feedbackCount,
      won_kwp: esg.won.kwp, won_tco2_per_year: esg.won.tCo2PerYear, quoted_tco2_per_year: esg.quoted.tCo2PerYear,
      suppliers: sup.length, suppliers_blocked: sup.filter((s) => s.status === 'blocked').length, suppliers_review_due: sup.filter((s) => s.next_review_local_date < this.clock().slice(0, 10)).length,
    };
    const ids: string[] = [];
    for (const a of p.actions.filter((x) => x.title.trim().length >= 3)) {
      const i = await this.raiseQualityIssue({ kind: 'improvement', severity: 'medium', title: a.title, description: `Action from the management review of ${p.held_on}.`, lead_id: null, owner_uid: a.owner_uid, due_local_date: a.due_local_date });
      ids.push(i.id);
    }
    const r: ManagementReview = { id: uuid(), tenant_id: this.session.tenantId, held_on: p.held_on, attendees: p.attendees.trim(), inputs, conclusions: p.conclusions.trim(), action_issue_ids: ids, created_at: this.clock(), created_by: this.session.uid };
    await this.store.create(`${this.tp}/management_reviews/${r.id}`, r);
    await this.server.audit({ action: 'quality.management_review', entity: 'management_review', entity_id: r.id, after: { actions: ids.length } });
    return r;
  }

  // ---------- installation price list ----------
  listInstallPrices(): Promise<InstallPriceDoc[]> { return this.store.list<InstallPriceDoc>(`${this.tp}/install_prices`); }
  /**
   * CFO/admin loads lines from a private price file. A new line is added; a line the CFO has not confirmed is replaced
   * by the file's version; a confirmed line is kept as it is (re-import is safe).
   */
  async importInstallPrices(file: unknown): Promise<{ added: number; updated: number; kept: number }> {
    if (!['cfo', 'admin'].includes(this.session.role)) throw new Error('Only the CFO or an admin can load installation prices.');
    const parsed = installFileSchema.safeParse(file);
    if (!parsed.success) throw new Error('This file is not a Solar AI Expert installation price file (format sae-install-prices-v1).');
    const have = new Map((await this.listInstallPrices()).map((d) => [d.id, d]));
    let added = 0; let updated = 0; let kept = 0;
    for (const l of parsed.data.lines) {
      const cur = have.get(l.id);
      if (cur?.reviewed_by) { kept++; continue; }
      const doc: InstallPriceDoc = { ...l, tenant_id: this.session.tenantId, source: parsed.data.source, reviewed_by: null, reviewed_at: null, created_by: cur?.created_by ?? this.session.uid, created_at: cur?.created_at ?? this.clock(), updated_at: this.clock() };
      await this.store.set(`${this.tp}/install_prices/${l.id}`, doc);
      if (cur) updated++; else added++;
    }
    await this.server.audit({ action: 'install_price.import', entity: 'install_price', entity_id: parsed.data.source, after: { added, updated, kept } });
    return { added, updated, kept };
  }
  /** The CFO sets size bands for a price the source gave as a range. Setting bands clears an earlier confirmation. */
  async setInstallTiers(id: string, tiers: InstallTier[]): Promise<void> {
    if (this.session.role !== 'cfo') throw new Error('Only the CFO sets size bands.');
    const cur = await this.store.get<InstallPriceDoc>(`${this.tp}/install_prices/${id}`);
    if (!cur) throw new Error('Price line not found.');
    if (cur.amount !== null) throw new Error('This line has one price; size bands are only for ranges.');
    const err = validTiers(tiers, cur);
    if (err) throw new Error(err);
    await this.store.set(`${this.tp}/install_prices/${id}`, { ...cur, tiers, reviewed_by: null, reviewed_at: null, updated_at: this.clock() });
    await this.server.audit({ action: 'install_price.tiers', entity: 'install_price', entity_id: id, after: { tiers } });
  }
  /** The CFO confirms a line before it may be relied on in a quote. */
  async reviewInstallPrice(id: string): Promise<void> {
    if (this.session.role !== 'cfo') throw new Error('Only the CFO can confirm a price line.');
    const cur = await this.store.get<InstallPriceDoc>(`${this.tp}/install_prices/${id}`);
    if (!cur) throw new Error('Price line not found.');
    const reviewed_by = `${this.session.displayName} (${this.session.uid})`;
    await this.store.set(`${this.tp}/install_prices/${id}`, { ...cur, reviewed_by, reviewed_at: this.clock(), updated_at: this.clock() });
    await this.server.audit({ action: 'install_price.review', entity: 'install_price', entity_id: id, after: { reviewed_by } });
  }

  // ---------- audit ----------
  async listAudit(): Promise<AuditEvent[]> {
    if (!['manager', 'admin'].includes(this.session.role)) return [];
    return (await this.store.list<AuditEvent>(`${this.tp}/audit_events`)).sort((a, b) => b.at.localeCompare(a.at));
  }
}

/** Client-side preview of the three options (same engine as the server; nothing is issued or stored). */
export async function previewOptions(service: SalesService, survey: Survey, finance?: FinanceAssumptions) {
  return prepareEngine(service.store, service.session.tenantId, survey, localDate(new Date()), finance ?? (await service.getFinance()).finance, DEFAULT_TEMPS, null);
}

export const ERASED_NAME = '[personal data erased]';
function monthsBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso); const b = new Date(toIso);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()) - (b.getUTCDate() < a.getUTCDate() ? 1 : 0);
}

export interface TrainingSession { id: string; tenant_id: string; member_uid: string; topic: string; trainer: string; held_on: string; result: 'competent' | 'needs_practice'; note: string; created_at: string; created_by: string }
