/**
 * Trusted server operations, written against DocStore so they run in Cloud Functions (Admin SDK adapter)
 * and, in DEMO mode only, in the browser. In Firebase mode clients cannot perform these writes (Rules deny).
 */
import type { DocStore } from '../data/store';
import { AlreadyExistsError } from '../data/store';
import type { BessSpec, EquipmentSpec, InverterSpec, ModuleSpec } from '../engine/equipment';
import type { Pricebook } from '../engine/pricebook';
import { DEFAULT_GRID_FACTOR, validGridFactor, type GridFactor } from './esg';
import type { Tariff } from '../engine/tariff';
import { generateOptions, type FinanceAssumptions } from '../engine/candidates';
import { localDate } from '../engine/time';
import type { SiteTemperatures } from '../engine/electrical';
import { auditEvent } from './audit';
import { checkCommercial, commercialFigures, validatePolicy, type CommercialPolicy } from './commercial';
import { uuid } from './canonical';
import { issueQuote, QuoteBlockedError, snapshotOptions, type QuoteVersion, type SourceManifestEntry } from './quote';
import { buildEngineInput, type Survey } from './survey';
import { runScheduler, idempotencyKey } from './followup';
import type { Activity, Followup, Lead, LeadStatus, Member, Task, TaskComment } from './types';
import type { Dispute } from './disputes';
import { planSync, PROVIDER_LABEL, type DocSyncRecord, type StorageAdapter, type StorageProvider, type SyncDocument } from './docsync';
import { DEFAULT_ROUTES, notify, type NotificationRoutes, type NotifyResult } from './notify';

export interface Actor { uid: string; displayName: string; role: string }

export const tenantPath = (t: string) => `tenants/${t}`;

export interface CatalogDoc { tenant_id: string; sku: string; category: string; spec: EquipmentSpec | null; approved: boolean; approved_by: string | null; approved_at: string | null }
export interface TariffDoc { tenant_id: string; id: string; tariff: Tariff;
  /** Same customer group across validity periods (e.g. VAT change); a quote uses the version effective on its date. */
  family?: string; label_vi?: string; label_en?: string; reviewed_at?: string | null;
  /** Item number in the decision's schedule; wholesale = price to a retail unit, never offered for a customer quote. */
  item?: string; wholesale?: boolean }

/** The family member effective on asOf (reviewed first), else the selected document itself. */
export function effectiveTariff(selected: TariffDoc, all: readonly TariffDoc[], asOf: string): TariffDoc {
  if (!selected.family) return selected;
  const live = all.filter((d) => d.family === selected.family && d.tariff.effectiveFrom <= asOf && (d.tariff.effectiveTo === null || d.tariff.effectiveTo >= asOf));
  return live.find((d) => d.tariff.reviewedBy) ?? live[0] ?? selected;
}
export type PricebookDoc = Pricebook & { tenant_id: string; created_at: string; created_by: string; updated_at: string; updated_by: string; schema_version: number };
export interface QuoteHeader { id: string; tenant_id: string; lead_id: string; owner_uid: string; assignee_uids: string[]; latest_version: number; latest_hash: string; latest_report_id: string; demo: boolean; updated_at: string;
  /** Balanced-option total (incl. VAT) of the latest version, for pipeline value; null if that option had no design. */
  latest_value_vnd?: number | null;
  latest_status?: 'pending_approval' | 'approved' | 'not_required';
  version_count?: number;
  /** Balanced option's size and energy of the latest version, for portfolio ESG figures (versions issued since ESG). */
  latest_esg?: { dcKwp: number; annualPvKwh: number; annualSelfKwh: number } | null }

export async function writeAudit(store: DocStore, e: Parameters<typeof auditEvent>[0]): Promise<void> {
  await store.create(`${tenantPath(e.tenant_id)}/audit_events/${e.id}`, auditEvent(e));
}

/** Choose the approved pricebook effective on the quote date (latest validFrom wins). */
export function pickPricebook(pbs: readonly Pricebook[], asOf: string): Pricebook | null {
  return [...pbs].filter((p) => p.status === 'approved' && p.validFrom <= asOf && p.validTo >= asOf).sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.version.localeCompare(a.version))[0] ?? null;
}


export interface EngineContext { pricebook: Pricebook | null; tariffDoc: TariffDoc; specs: EquipmentSpec[]; input: ReturnType<typeof buildEngineInput>['input']; assumptions: string[]; out: ReturnType<typeof generateOptions> }

/** Load approved catalog, the effective approved pricebook and the survey's tariff, then run the engine. */
export async function prepareEngine(store: DocStore, tenantId: string, survey: Survey, asOf: string, finance: FinanceAssumptions, temps: SiteTemperatures, hourlyPvPerKwp: number[] | null): Promise<EngineContext> {
  const tp = tenantPath(tenantId);
  const pricebook = pickPricebook(await store.list<PricebookDoc>(`${tp}/pricebooks`), asOf);
  const catalog = (await store.list<CatalogDoc>(`${tp}/catalog`)).filter((c) => c.approved);
  const selectedTariff = survey.tariffId ? await store.get<TariffDoc>(`${tp}/tariffs/${survey.tariffId}`) : null;
  const tariffDoc = selectedTariff?.family ? effectiveTariff(selectedTariff, await store.list<TariffDoc>(`${tp}/tariffs`), asOf.slice(0, 10)) : selectedTariff;
  if (!tariffDoc) throw new QuoteBlockedError(['no tariff selected for this survey (BLOCKED_REAL_DATA until an official tariff is loaded)']);
  const specs = catalog.map((c) => c.spec).filter((s): s is EquipmentSpec => s !== null);
  const mounting = catalog.find((c) => c.category === 'mounting')?.sku ?? null;
  const bos = catalog.find((c) => c.category === 'bos')?.sku ?? null;
  const { input, assumptions, issues: inputIssues } = buildEngineInput({
    survey, asOfDate: asOf,
    catalog: { modules: specs.filter((s): s is ModuleSpec => s.category === 'module'), inverters: specs.filter((s): s is InverterSpec => s.category === 'inverter'), bess: specs.filter((s): s is BessSpec => s.category === 'bess'), mountingSkuPerModule: mounting, bosSkuPerKwp: bos },
    pricebook, tariff: tariffDoc.tariff, finance, temps, hourlyPvPerKwp,
  });
  const out = generateOptions(input);
  out.issues.push(...inputIssues);
  return { pricebook, tariffDoc, specs, input, assumptions, out };
}

export interface DiscountRequest { vnd: number; reason: string }
export interface IssueRequest { tenantId: string; leadId: string; actor: Actor; now: string; validityDays: number; finance: FinanceAssumptions; temps: SiteTemperatures; allowDemo: boolean; hourlyPvPerKwp?: number[] | null; discount?: DiscountRequest | null;
  /** Spark (no server): the CFO policy may auto-approve only undiscounted quotes; every discount goes to the CFO. */
  discountsNeedCfo?: boolean }

/** Grid emission factor set by an admin (settings/esg), else the official default. */
export async function loadGridFactor(store: DocStore, tenantId: string): Promise<GridFactor> {
  const f = await store.get<GridFactor & { set_by?: string }>(`${tenantPath(tenantId)}/settings/esg`).catch(() => null);
  return f && validGridFactor(f) === null ? { tCo2PerMWh: f.tCo2PerMWh, year: f.year, source: f.source } : DEFAULT_GRID_FACTOR;
}

export async function loadCommercialPolicy(store: DocStore, tenantId: string): Promise<CommercialPolicy | null> {
  const p = await store.get<CommercialPolicy>(`${tenantPath(tenantId)}/settings/commercial_policy`).catch(() => null);
  return p && validatePolicy(p).length === 0 ? p : null;
}

/** Discount requested by sales at issuance: whole VND, with a reason; hard cap 50% of any option (policy limits are lower). */
export function validateDiscount(d: DiscountRequest | null | undefined): string[] {
  if (!d || d.vnd === 0) return [];
  const out: string[] = [];
  if (!Number.isInteger(d.vnd) || d.vnd < 0) out.push('Discount must be a whole, non-negative VND amount.');
  if (d.vnd > 0 && (typeof d.reason !== 'string' || d.reason.trim().length < 5)) out.push('A discount needs a reason (at least 5 characters).');
  return out;
}

export async function serverIssueQuote(store: DocStore, r: IssueRequest): Promise<QuoteVersion> {
  const tp = tenantPath(r.tenantId);
  const lead = await store.get<Lead>(`${tp}/leads/${r.leadId}`);
  if (!lead) throw new QuoteBlockedError(['lead not found']);
  const surveys = await store.list<Survey>(`${tp}/leads/${r.leadId}/surveys`);
  const survey = surveys.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  if (!survey) throw new QuoteBlockedError(['no survey saved for this lead']);
  const asOf = localDate(r.now);
  const discountIssues = validateDiscount(r.discount);
  if (discountIssues.length) throw new QuoteBlockedError(discountIssues);
  const discountVnd = r.discount?.vnd ?? 0;
  const ctx = await prepareEngine(store, r.tenantId, survey, asOf, { ...r.finance, approvedDiscountVnd: discountVnd }, r.temps, r.hourlyPvPerKwp ?? null);
  if (discountVnd > 0) {
    const tooBig = snapshotOptions(ctx.out).map(commercialFigures).filter((f) => f && f.discount_pct > 50);
    if (tooBig.length) throw new QuoteBlockedError([`Discount is more than 50% of the ${tooBig.map((f) => f!.tier).join(', ')} option.`]);
  }
  const policy = await loadCommercialPolicy(store, r.tenantId);
  const gridFactor = await loadGridFactor(store, r.tenantId);
  const { pricebook, tariffDoc, specs, input, assumptions, out } = ctx;
  const manifest: SourceManifestEntry[] = [
    ...survey.roofPlanes.map((p) => ({ item: `Roof plane "${p.label}" dimensions`, source: p.measurementSource, version: null, state: (p.measurementSource === 'demo_fixture' ? 'DEMO' : ['tape_measured', 'laser_measured', 'drawing'].includes(p.measurementSource) ? 'VERIFIED' : 'UNVERIFIED') as SourceManifestEntry['state'] })),
    ...survey.roofPlanes.map((p) => { const y = survey.yields[p.id]; return { item: `PV yield "${p.label}"`, source: y ? `${y.kind}${y.datasetVersion ? ` ${y.datasetVersion}` : ''}` : 'missing', version: y?.fetchedAt ?? null, state: y?.state ?? 'BLOCKED_REAL_DATA' }; }),
    { item: 'Pricebook', source: pricebook ? pricebook.sourceDocument : 'missing', version: pricebook?.version ?? null, state: pricebook ? (pricebook.demo ? 'DEMO' : 'VERIFIED') : 'BLOCKED_REAL_DATA' },
    { item: 'Tariff', source: tariffDoc.tariff.sourceDocument, version: tariffDoc.tariff.version, state: tariffDoc.tariff.demo ? 'DEMO' : 'VERIFIED' },
    { item: 'Equipment datasheets', source: [...new Set(specs.map((s) => `${s.sku}@${s.version}`))].join(', ') || 'missing', version: null, state: specs.length === 0 ? 'BLOCKED_REAL_DATA' : specs.some((s) => s.demo) ? 'DEMO' : 'VERIFIED' },
    { item: 'Electricity bills', source: `${survey.bills.length} bill(s): ${[...new Set(survey.bills.map((b) => b.source))].join(', ') || 'none'}`, version: null, state: survey.bills.length ? 'VERIFIED' : 'BLOCKED_REAL_DATA' },
    { item: 'Interval load data', source: survey.interval ? survey.interval.source : 'not provided', version: null, state: survey.interval ? 'VERIFIED' : 'UNVERIFIED' },
  ];
  const headerPath = `${tp}/quotes/${r.leadId}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await store.list<QuoteVersion>(`${headerPath}/versions`);
    const qv = await issueQuote({
      tenant_id: r.tenantId, quote_id: r.leadId, lead_id: r.leadId, issued_by_uid: r.actor.uid, issued_by_name: r.actor.displayName, now: r.now, validityDays: r.validityDays,
      existingVersions: existing.map((v) => v.snapshot.version), engineOutput: out,
      customer: { name: lead.customer_name, address: lead.address }, site: { address: survey.site.address, lat: survey.site.lat, lon: survey.site.lon, mapsUrl: survey.site.mapsUrl || null, buildingType: survey.site.buildingType },
      roofPlanes: survey.roofPlanes, billing: { billsCount: input.load.billsCount, monthlyKwh: input.load.monthlyKwh, tariffId: tariffDoc.tariff.id, tariffVersion: tariffDoc.tariff.version, hasIntervalData: input.load.hourlyKwh !== null },
      pricebook: { id: pricebook?.id ?? 'none', version: pricebook?.version ?? 'none', demo: pricebook?.demo ?? false }, tariff: { id: tariffDoc.tariff.id, version: tariffDoc.tariff.version, demo: tariffDoc.tariff.demo },
      assumptions, sourceManifest: manifest, consentGiven: !!lead.consent?.given && !lead.consent.withdrawn_at && !lead.erased, allowDemo: r.allowDemo,
      requiresApproval: true,
      esg: { gridFactor, years: r.finance.years, degradationPctPerYear: r.finance.pvDegradationPctPerYear },
    });
    try {
      await store.create(`${headerPath}/versions/${qv.snapshot.version}`, qv);
    } catch (e) {
      if (e instanceof AlreadyExistsError) continue; // concurrent issuance took this number; recompute
      throw e;
    }
    const balanced = qv.snapshot.options.find((o) => o.tier === 'balanced')?.design ?? null;
    const header: QuoteHeader = { id: r.leadId, tenant_id: r.tenantId, lead_id: r.leadId, owner_uid: lead.owner_uid, assignee_uids: lead.assignee_uids, latest_version: qv.snapshot.version, latest_hash: qv.content_hash, latest_report_id: qv.snapshot.report_id, demo: qv.snapshot.demo, updated_at: r.now, latest_value_vnd: balanced ? balanced.capex.totalVnd : null, latest_status: qv.snapshot.approval_status, version_count: existing.length + 1, latest_esg: balanced ? { dcKwp: balanced.dcKwp, annualPvKwh: balanced.energy.annualPvKwh, annualSelfKwh: balanced.energy.annualSelfKwh } : null };
    const prevHeader = await store.get<QuoteHeader>(headerPath);
    if (!prevHeader || prevHeader.latest_version < header.latest_version) await store.set(headerPath, header);
    await writeAudit(store, { id: uuid(), tenant_id: r.tenantId, at: r.now, actor_uid: r.actor.uid, action: 'quote.issue', entity: 'quote_version', entity_id: `${r.leadId}/v${qv.snapshot.version}`, after: { report_id: qv.snapshot.report_id, hash: qv.content_hash, pricebook: qv.snapshot.pricebook, engine: qv.snapshot.engine_version }, request_id: uuid() });
    const policyCheck = checkCommercial(qv.snapshot.options, policy);
    const check = r.discountsNeedCfo && discountVnd > 0 && !policyCheck.needs_cfo
      ? { ...policyCheck, needs_cfo: true, reasons: [...policyCheck.reasons, 'Discounts need CFO approval on this plan.'] }
      : policyCheck;
    for (const kind of ['commercial', 'technical'] as const) {
      const id = `${r.leadId}-v${qv.snapshot.version}-${kind}`;
      const base = { id, tenant_id: r.tenantId, kind, status: 'pending', quote_id: r.leadId, version: qv.snapshot.version, report_id: qv.snapshot.report_id, requested_by: r.actor.uid, requested_at: r.now, decided_by: null as string | null, decided_at: null as string | null, decision_note: null as string | null, updated_at: r.now, updated_by: r.actor.uid };
      if (kind === 'technical') { await store.set(`${tp}/approvals/${id}`, base); continue; }
      const commercial = { ...base, policy_check: check, discount_vnd: discountVnd, discount_reason: discountVnd > 0 ? r.discount!.reason.trim() : null };
      if (!check.needs_cfo) Object.assign(commercial, { status: 'approved', decided_by: `policy:${check.policy_version}`, decided_at: r.now, decision_note: `Within CFO policy ${check.policy_version}${policy?.demo ? ' (DEMO thresholds)' : ''}.` });
      await store.set(`${tp}/approvals/${id}`, commercial);
      await writeAudit(store, { id: uuid(), tenant_id: r.tenantId, at: r.now, actor_uid: r.actor.uid, action: check.needs_cfo ? 'approval.commercial.needs_cfo' : 'approval.commercial.within_policy', entity: 'approval', entity_id: id, after: { policy_check: check, discount_vnd: discountVnd }, request_id: uuid() });
      if (check.needs_cfo) {
        const cfos = (await store.list<Member>(`${tp}/members`)).filter((m) => m.active && m.role === 'cfo').map((m) => m.uid);
        await notify(store, r.tenantId, { kind: 'quote_issued', eventKey: `${r.leadId}:v${qv.snapshot.version}:cfo`, recipients: cfos, actor_uid: r.actor.uid, title: `CFO approval needed: ${qv.snapshot.report_id}`, body: `${lead.customer_name}: ${check.reasons.join(' ')}`, lead_id: r.leadId }, r.now, await loadRoutes(store, r.tenantId));
      }
    }
    await notify(store, r.tenantId, { kind: 'quote_issued', eventKey: `${r.leadId}:v${qv.snapshot.version}`, recipients: [lead.owner_uid, ...lead.assignee_uids], actor_uid: r.actor.uid, title: `Quote ${qv.snapshot.report_id} issued`, body: `${lead.customer_name}: version ${qv.snapshot.version}${balanced ? `, Balanced option ${balanced.dcKwp} kWp, ${balanced.capex.totalVnd.toLocaleString('en-US')} VND` : ''}. Awaiting commercial and technical approval.`, lead_id: r.leadId }, r.now, await loadRoutes(store, r.tenantId));
    return qv;
  }
  throw new Error('Could not allocate a quote version after 5 attempts.');
}

export interface ReminderRunResult { notified: number; suppressed: number; skippedAlreadySent: number }

/** Idempotent reminder run for one tenant. Notification doc id = idempotency key; create() fails if it exists. */
/**
 * Without a server (Spark plan) each signed-in person runs reminders for themselves: only the leads they can see,
 * only notifications addressed to them, writes stamped with their own uid.
 */
export interface ReminderScope { uid: string; leads: Lead[] }

export async function serverRunReminders(store: DocStore, tenantId: string, now: string, scope: ReminderScope | null = null): Promise<ReminderRunResult> {
  const tp = tenantPath(tenantId);
  const leads = scope ? scope.leads : await store.list<Lead>(`${tp}/leads`);
  const statusMap = new Map<string, LeadStatus>(leads.map((l) => [l.id, l.status]));
  const followups: Followup[] = [];
  for (const l of leads) followups.push(...(await store.list<Followup>(`${tp}/leads/${l.id}/followups`)));
  const sentKeys = new Set((await store.list<{ idempotency_key: string }>(`${tp}/notifications`, scope ? [{ field: 'recipient_uid', op: '==', value: scope.uid }] : [])).map((n) => n.idempotency_key));
  const all = runScheduler(now, followups, statusMap, sentKeys);
  const res = scope ? { ...all, toNotify: all.toNotify.filter((n) => n.recipient_uid === scope.uid) } : all;
  const routes = await loadRoutes(store, tenantId);
  let notified = 0;
  let skipped = res.skippedAlreadySent;
  for (const n of res.toNotify) {
    const id = n.key.replace(/[^A-Za-z0-9_-]/g, '_');
    try {
      const lead = leads.find((l) => l.id === n.lead_id);
      await store.create(`${tp}/notifications/${id}`, { id, tenant_id: tenantId, idempotency_key: n.key, followup_id: n.followup_id, lead_id: n.lead_id, recipient_uid: n.recipient_uid, created_at: now, channel: 'in_app', kind: 'followup_due', title: 'Follow-up due', body: lead ? `Follow up with ${lead.customer_name}.` : 'A follow-up is due.', task_id: null, read_at: null });
      notified++;
      // External channels only (in-app already written above); the outbox key is derived from the same reminder key.
      await notify(store, tenantId, { kind: 'followup_due', eventKey: n.key, recipients: [], title: 'Follow-up due', body: lead ? `Follow up with ${lead.customer_name} today.` : 'A follow-up is due.', lead_id: n.lead_id, followup_id: n.followup_id }, now, routes);
    } catch (e) {
      if (e instanceof AlreadyExistsError) skipped++;
      else throw e;
    }
  }
  for (const id of res.toSuppress) {
    const f = followups.find((x) => x.id === id)!;
    await store.update(`${tp}/leads/${f.lead_id}/followups/${id}`, { status: 'suppressed', updated_at: now, updated_by: scope ? scope.uid : 'system' });
  }
  if (notified || res.toSuppress.length) await writeAudit(store, { id: uuid(), tenant_id: tenantId, at: now, actor_uid: scope ? scope.uid : 'system:scheduler', action: 'reminders.run', entity: 'tenant', entity_id: tenantId, after: { notified, suppressed: res.toSuppress.length, keys: res.toNotify.map((n) => idempotencyKey({ tenant_id: tenantId, id: n.followup_id, due_local_date: n.key.split(':').pop()! })) }, request_id: uuid() });
  return { notified, suppressed: res.toSuppress.length, skippedAlreadySent: skipped };
}

export async function loadRoutes(store: DocStore, tenantId: string): Promise<NotificationRoutes> {
  const doc = await store.get<Partial<NotificationRoutes>>(`${tenantPath(tenantId)}/settings/notification_routes`).catch(() => null);
  return { telegram: { ...DEFAULT_ROUTES.telegram, ...(doc?.telegram ?? {}) }, zalo: { ...DEFAULT_ROUTES.zalo, ...(doc?.zalo ?? {}) } };
}

/** Trigger logic: an activity with @mentions notifies the mentioned members who can see the lead. */
export async function serverOnActivity(store: DocStore, tenantId: string, a: Activity, now: string): Promise<NotifyResult | null> {
  if (!a.mentions?.length) return null;
  const lead = await store.get<Lead>(`${tenantPath(tenantId)}/leads/${a.lead_id}`);
  if (!lead) return null;
  const ok: string[] = [];
  for (const uid of a.mentions) {
    const m = await store.get<Member>(`${tenantPath(tenantId)}/members/${uid}`).catch(() => null);
    if (m?.active && (['manager', 'admin', 'cfo'].includes(m.role) || lead.owner_uid === uid || lead.assignee_uids.includes(uid))) ok.push(uid);
  }
  return notify(store, tenantId, { kind: 'mention', eventKey: `activity:${a.id}`, recipients: ok, actor_uid: a.created_by, title: `You were mentioned on ${lead.customer_name}`, body: a.summary, lead_id: a.lead_id }, now, await loadRoutes(store, tenantId));
}

/** Trigger logic: a task comment notifies mentioned members and the other task participants. */
export async function serverOnTaskComment(store: DocStore, tenantId: string, c: TaskComment, now: string): Promise<NotifyResult | null> {
  const task = await store.get<Task>(`${tenantPath(tenantId)}/tasks/${c.task_id}`);
  if (!task) return null;
  // Only members who can open the task (participants and managers) are notified, so every notification can be opened.
  const mentioned: string[] = [];
  for (const uid of c.mentions) {
    const m = await store.get<Member>(`${tenantPath(tenantId)}/members/${uid}`).catch(() => null);
    if (m?.active && (['manager', 'admin'].includes(m.role) || uid === task.creator_uid || uid === task.assignee_uid)) mentioned.push(uid);
  }
  const routes = await loadRoutes(store, tenantId);
  const a = await notify(store, tenantId, { kind: 'mention', eventKey: `task_comment:${c.id}`, recipients: mentioned, actor_uid: c.author_uid, title: `You were mentioned on task “${task.title}”`, body: c.body, task_id: task.id, lead_id: task.lead_id }, now, routes);
  const others = [task.creator_uid, task.assignee_uid].filter((u) => !mentioned.includes(u));
  const b = await notify(store, tenantId, { kind: 'task_comment', eventKey: `task_comment:${c.id}`, recipients: others, actor_uid: c.author_uid, title: c.kind === 'handoff' ? `Task handed over: “${task.title}”` : `New comment on “${task.title}”`, body: c.body, task_id: task.id, lead_id: task.lead_id }, now, routes);
  return { inApp: a.inApp + b.inApp, outbox: a.outbox + b.outbox, duplicates: a.duplicates + b.duplicates };
}

/** Trigger logic: task created/reassigned → new assignee; status changed → the other participant. */
export async function serverOnTaskWrite(store: DocStore, tenantId: string, before: Task | null, after: Task, actorUid: string, now: string): Promise<NotifyResult> {
  const routes = await loadRoutes(store, tenantId);
  const total: NotifyResult = { inApp: 0, outbox: 0, duplicates: 0 };
  const add = (r: NotifyResult) => { total.inApp += r.inApp; total.outbox += r.outbox; total.duplicates += r.duplicates; };
  if (!before || before.assignee_uid !== after.assignee_uid) {
    add(await notify(store, tenantId, { kind: 'task_assigned', eventKey: `${after.id}:${after.assignee_uid}:${after.updated_at}`, recipients: [after.assignee_uid], actor_uid: actorUid, title: `Task assigned to you: “${after.title}”`, body: `Due ${after.due_local_date}, priority ${after.priority}.`, task_id: after.id, lead_id: after.lead_id }, now, routes));
  }
  if (before && before.status !== after.status) {
    const to = actorUid === after.assignee_uid ? after.creator_uid : after.assignee_uid;
    add(await notify(store, tenantId, { kind: 'task_status', eventKey: `${after.id}:${after.status}:${after.updated_at}`, recipients: [to], actor_uid: actorUid, title: `Task “${after.title}” is now ${after.status.replace('_', ' ')}`, body: after.acceptance_note ?? '', task_id: after.id, lead_id: after.lead_id }, now, routes));
  }
  return total;
}

/** Trigger logic: lead owner/assignees changed → notify the people who gained the lead. */
export async function serverOnLeadAssign(store: DocStore, tenantId: string, before: Lead, after: Lead, actorUid: string, now: string): Promise<NotifyResult | null> {
  const prev = new Set([before.owner_uid, ...before.assignee_uids]);
  const gained = [after.owner_uid, ...after.assignee_uids].filter((u) => !prev.has(u));
  if (!gained.length) return null;
  return notify(store, tenantId, { kind: 'lead_assigned', eventKey: `${after.id}:${after.updated_at}`, recipients: gained, actor_uid: actorUid, title: `Lead assigned: ${after.customer_name}`, body: `Status ${after.status}.`, lead_id: after.id }, now, await loadRoutes(store, tenantId));
}

/** Trigger logic for dispute cases: managers on open/appeal, the reviewer on assignment, parties on decisions. */
export async function serverOnDispute(store: DocStore, tenantId: string, before: Dispute | null, after: Dispute, now: string): Promise<NotifyResult | null> {
  if (before && before.status === after.status && before.reviewer_uid === after.reviewer_uid && before.appeal_reviewer_uid === after.appeal_reviewer_uid) return null;
  const routes = await loadRoutes(store, tenantId);
  const managers = (await store.list<Member>(`${tenantPath(tenantId)}/members`)).filter((m) => m.active && ['manager', 'admin'].includes(m.role)).map((m) => m.uid);
  const base = { kind: 'dispute' as const, actor_uid: after.updated_by, lead_id: after.subject.type === 'lead' ? after.subject.id : null, task_id: after.subject.type === 'task' ? after.subject.id : null };
  const s = after.status;
  if (s === 'open') return notify(store, tenantId, { ...base, eventKey: `${after.id}:opened`, recipients: managers, title: `Dispute raised: ${after.subject.title}`, body: after.reason }, now, routes);
  if (s === 'appealed') return notify(store, tenantId, { ...base, eventKey: `${after.id}:appealed`, recipients: managers, title: `Appeal filed: ${after.subject.title}`, body: after.appeal?.reason ?? '' }, now, routes);
  if (s === 'under_review' || s === 'appeal_review') {
    const r = s === 'under_review' ? after.reviewer_uid : after.appeal_reviewer_uid;
    return r ? notify(store, tenantId, { ...base, eventKey: `${after.id}:${s}:${r}`, recipients: [r], title: `You are the reviewer for: ${after.subject.title}`, body: after.reason }, now, routes) : null;
  }
  const dec = s === 'closed' ? after.appeal_decision ?? after.decision : after.decision;
  if (!dec) return null;
  return notify(store, tenantId, { ...base, eventKey: `${after.id}:${s}:decision`, recipients: after.parties, title: s === 'decided' ? `Dispute decided: ${after.subject.title}` : `Dispute closed: ${after.subject.title}`, body: `${dec.outcome.replace('_', ' ')}: ${dec.note}` }, now, routes);
}

export interface DocumentStorageSettings { provider: StorageProvider | null; simulated: boolean; root_folder_name: string }
export const DEFAULT_STORAGE: DocumentStorageSettings = { provider: null, simulated: true, root_folder_name: 'Solar AI Expert' };

export async function loadStorageSettings(store: DocStore, tenantId: string): Promise<DocumentStorageSettings> {
  const doc = await store.get<Partial<DocumentStorageSettings>>(`${tenantPath(tenantId)}/settings/document_storage`).catch(() => null);
  return { ...DEFAULT_STORAGE, ...(doc ?? {}) };
}

export interface DocSyncResult { provider: StorageProvider | null; uploaded: number; alreadySynced: number; failed: number; skipped: number; records: DocSyncRecord[] }

/**
 * Collect a lead's documents from trusted data (issued quote versions rendered to the customer PDF, meeting notes
 * from the activity log, the latest survey summary) and sync them through the configured adapter. Idempotent.
 */
export async function serverSyncLeadDocuments(store: DocStore, tenantId: string, leadId: string, deps: { adapters: readonly StorageAdapter[]; renderPdf: (q: QuoteVersion) => Promise<Uint8Array>; actor: Actor; now: string }): Promise<DocSyncResult> {
  const tp = tenantPath(tenantId);
  const lead = await store.get<Lead>(`${tp}/leads/${leadId}`);
  if (!lead) throw new Error('Lead not found.');
  const settings = await loadStorageSettings(store, tenantId);
  const enc = new TextEncoder();
  const docs: SyncDocument[] = [];
  for (const q of await store.list<QuoteVersion>(`${tp}/quotes/${leadId}/versions`)) {
    docs.push({ kind: 'quote_pdf', entityId: `${leadId}-v${q.snapshot.version}`, name: `${q.snapshot.report_id}.pdf`, contentType: 'application/pdf', bytes: await deps.renderPdf(q) });
  }
  const acts = (await store.list<Activity>(`${tp}/leads/${leadId}/activities`)).filter((a) => ['note', 'call', 'visit', 'meeting', 'message'].includes(a.kind)).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  if (acts.length) {
    const text = [`Meeting and contact notes: ${lead.customer_name}`, '', ...acts.map((a) => `${a.occurred_at}  [${a.kind}]  ${a.summary}`)].join('\n');
    docs.push({ kind: 'meeting_notes', entityId: leadId, name: 'Meeting and contact notes.txt', contentType: 'text/plain', bytes: enc.encode(text) });
  }
  const surveys = (await store.list<Survey>(`${tp}/leads/${leadId}/surveys`)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (surveys[0]) {
    const sv = surveys[0];
    const summary = { site: sv.site, roof_planes: sv.roofPlanes, bills: sv.bills.map((b) => ({ period: `${b.periodStart}..${b.periodEnd}`, kwh: b.kwh, confirmed: !!b.confirmedBy })), goals: sv.goals, photos_sha256: sv.photos };
    docs.push({ kind: 'survey', entityId: sv.id, name: 'Site survey summary.json', contentType: 'application/json', bytes: enc.encode(JSON.stringify(summary, null, 2)) });
  }
  const res: DocSyncResult = { provider: settings.provider, uploaded: 0, alreadySynced: 0, failed: 0, skipped: 0, records: [] };
  const adapter = settings.provider ? deps.adapters.find((a) => a.provider === settings.provider && a.simulated === settings.simulated) ?? null : null;
  const plan = await planSync(settings.provider ?? 'gdrive', settings.root_folder_name, lead, docs);
  for (const item of plan) {
    const path = `${tp}/leads/${leadId}/doc_sync/${item.key}`;
    const prev = await store.get<DocSyncRecord>(path);
    if (prev?.status === 'synced') { res.alreadySynced++; res.records.push(prev); continue; }
    const base: DocSyncRecord = { id: item.key, tenant_id: tenantId, lead_id: leadId, provider: settings.provider ?? 'gdrive', simulated: settings.simulated, kind: item.doc.kind, entity_id: item.doc.entityId, name: item.doc.name, sha256: item.sha, size_bytes: item.doc.bytes.length, path: item.path, status: 'skipped', file_id: null, web_url: null, attempts: prev?.attempts ?? 0, last_error: null, synced_at: null, updated_at: deps.now };
    if (!adapter) {
      const rec = { ...base, last_error: settings.provider ? `No ${PROVIDER_LABEL[settings.provider]} adapter is configured.` : 'No document storage is configured for this tenant.' };
      await store.set(path, rec); res.skipped++; res.records.push(rec); continue;
    }
    let rec: DocSyncRecord = base;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const folderId = await adapter.ensureFolder(item.path);
        const up = await adapter.upload(folderId, item.doc.name, item.doc.contentType, item.doc.bytes, item.key);
        rec = { ...base, status: 'synced', file_id: up.fileId, web_url: up.webUrl, attempts: base.attempts + attempt + 1, synced_at: deps.now };
        break;
      } catch (e) {
        rec = { ...base, status: 'failed', attempts: base.attempts + attempt + 1, last_error: e instanceof Error ? e.message : String(e) };
      }
    }
    await store.set(path, rec);
    res.records.push(rec);
    if (rec.status === 'synced') {
      res.uploaded++;
      const id = uuid();
      await store.create(`${tp}/leads/${leadId}/activities/${id}`, { id, tenant_id: tenantId, lead_id: leadId, kind: 'file', summary: `Filed “${item.doc.name}” to ${PROVIDER_LABEL[adapter.provider]}${adapter.simulated ? ' (simulated)' : ''}: ${item.path.join(' / ')}`, occurred_at: deps.now, eligible_for_followup: false, created_at: deps.now, created_by: deps.actor.uid, updated_at: deps.now, updated_by: deps.actor.uid, schema_version: 1 });
    } else res.failed++;
  }
  await writeAudit(store, { id: uuid(), tenant_id: tenantId, at: deps.now, actor_uid: deps.actor.uid, action: 'documents.sync', entity: 'lead', entity_id: leadId, after: { provider: settings.provider, simulated: settings.simulated, uploaded: res.uploaded, alreadySynced: res.alreadySynced, failed: res.failed, skipped: res.skipped }, request_id: uuid() });
  return res;
}
