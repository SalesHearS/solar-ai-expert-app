/**
 * Cloud Functions (2nd gen, asia-southeast1). Requires the Blaze plan. All trusted writes happen here:
 * issued quote versions, notifications, audit events and model-run records.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import Anthropic from '@anthropic-ai/sdk';
import { AdminStore } from './adminStore';
import { extractBillWithClaude } from './claudeOcr';
import { serverIssueQuote, serverOnActivity, serverOnDispute, serverOnLeadAssign, serverOnTaskComment, serverOnTaskWrite, serverRunReminders, serverSyncLeadDocuments, writeAudit } from '../../src/domain/server';
import type { StorageAdapter } from '../../src/domain/docsync';
import { renderQuotePdf } from '../../src/domain/pdf';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dispatchOutbox, type ChannelAdapter } from '../../src/domain/notify';
import type { Dispute } from '../../src/domain/disputes';
import { QuoteBlockedError } from '../../src/domain/quote';
import { fetchPvgis, type PvgisParams, type PvgisCache } from '../../src/domain/pvgis';
import { tasksToEscalate } from '../../src/domain/tasks';
import { uuid } from '../../src/domain/canonical';
import { DEFAULT_FINANCE, DEFAULT_TEMPS } from '../../src/fixtures/demo';
import type { FinanceAssumptions } from '../../src/engine/candidates';
import type { Activity, Lead, Member, Task, TaskComment } from '../../src/domain/types';
import type { YieldSource } from '../../src/engine/yieldModel';

initializeApp();
const db = getFirestore();
const store = new AdminStore(db);
setGlobalOptions({ region: 'asia-southeast1', maxInstances: 10 });
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
/** DEMO fixtures may only be issued where this env var is exactly "true" (staging); never in production. */
const allowDemo = () => process.env.ALLOW_DEMO_QUOTES === 'true';

async function memberOf(req: CallableRequest): Promise<{ uid: string; tenantId: string; member: Member }> {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const ptr = await db.doc(`userTenants/${req.auth.uid}`).get();
  const tenantId = ptr.get('tenant_id') as string | undefined;
  if (!tenantId) throw new HttpsError('permission-denied', 'Not a member of any tenant.');
  const m = await db.doc(`tenants/${tenantId}/members/${req.auth.uid}`).get();
  if (!m.exists || m.get('active') !== true) throw new HttpsError('permission-denied', 'Membership inactive.');
  return { uid: req.auth.uid, tenantId, member: m.data() as Member };
}

/** Simple fixed-window rate limit per user and action (transactional counter). */
async function rateLimit(tenantId: string, uid: string, action: string, max: number, windowMs: number): Promise<void> {
  const ref = db.doc(`tenants/${tenantId}/rate_limits/${uid}_${action}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const now = Date.now();
    const start = (s.get('window_start') as number | undefined) ?? 0;
    const count = now - start > windowMs ? 0 : ((s.get('count') as number | undefined) ?? 0);
    if (count >= max) throw new HttpsError('resource-exhausted', 'Too many requests; try again later.');
    tx.set(ref, { window_start: now - start > windowMs ? now : start, count: count + 1 });
  });
}

export const issueQuote = onCall({ enforceAppCheck: false }, async (req) => {
  const { uid, tenantId, member } = await memberOf(req);
  if (!['sales', 'manager', 'admin'].includes(member.role)) throw new HttpsError('permission-denied', 'Your role cannot issue quotes.');
  const { leadId, validityDays, discount } = (req.data ?? {}) as { leadId?: string; validityDays?: number; discount?: { vnd?: unknown; reason?: unknown } | null };
  const disc = discount && typeof discount === 'object' ? { vnd: Number(discount.vnd ?? 0), reason: typeof discount.reason === 'string' ? discount.reason.slice(0, 300) : '' } : null;
  if (typeof leadId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(leadId)) throw new HttpsError('invalid-argument', 'leadId required.');
  const lead = await store.get<Lead>(`tenants/${tenantId}/leads/${leadId}`);
  if (!lead) throw new HttpsError('not-found', 'Lead not found.');
  if (member.role === 'sales' && lead.owner_uid !== uid && !lead.assignee_uids.includes(uid)) throw new HttpsError('permission-denied', 'Not your lead.');
  await rateLimit(tenantId, uid, 'issueQuote', 30, 3_600_000);
  // Finance assumptions and discounts come from CFO-managed tenant settings, never from the client.
  const settings = (await store.get<{ finance?: Partial<FinanceAssumptions> }>(`tenants/${tenantId}/settings/finance`))?.finance ?? {};
  try {
    return await serverIssueQuote(store, { tenantId, leadId, actor: { uid, displayName: member.display_name, role: member.role }, now: new Date().toISOString(), validityDays: Math.min(90, Math.max(1, Number(validityDays) || 30)), finance: { ...DEFAULT_FINANCE, ...settings }, temps: DEFAULT_TEMPS, allowDemo: allowDemo(), discount: disc });
  } catch (e) {
    if (e instanceof QuoteBlockedError) throw new HttpsError('failed-precondition', e.message, { reasons: e.reasons });
    logger.error('issueQuote failed', { tenantId, leadId, err: e instanceof Error ? e.message : String(e) });
    throw new HttpsError('internal', 'Quote issuance failed.');
  }
});

/** Idempotent reminders: every 15 minutes, all tenants. Notification id = idempotency key (create() fails on repeat). */
export const runReminders = onSchedule({ schedule: 'every 15 minutes', timeZone: 'Asia/Ho_Chi_Minh' }, async () => {
  const tenants = await db.collection('tenants').listDocuments();
  for (const t of tenants) {
    const r = await serverRunReminders(store, t.id, new Date().toISOString());
    if (r.notified || r.suppressed) logger.info('reminders', { tenant: t.id, ...r });
  }
});

export const runRemindersNow = onCall(async (req) => {
  const { uid, tenantId, member } = await memberOf(req);
  if (!['manager', 'admin'].includes(member.role)) throw new HttpsError('permission-denied', 'Managers only.');
  await rateLimit(tenantId, uid, 'runRemindersNow', 10, 3_600_000);
  return serverRunReminders(store, tenantId, new Date().toISOString());
});

export const escalateTasks = onSchedule({ schedule: 'every day 08:00', timeZone: 'Asia/Ho_Chi_Minh' }, async () => {
  for (const t of await db.collection('tenants').listDocuments()) {
    const tasks = await store.list<Task>(`tenants/${t.id}/tasks`);
    for (const id of tasksToEscalate(tasks, new Date().toISOString())) {
      await store.update(`tenants/${t.id}/tasks/${id}`, { escalated: true, updated_at: new Date().toISOString(), updated_by: 'system:escalation' });
    }
  }
});

/** PVGIS yield via server (CORS, caching, retries). Inputs are not personal data; cache is global. */
export const pvgisYield = onCall({ timeoutSeconds: 60 }, async (req) => {
  const { uid, tenantId } = await memberOf(req);
  await rateLimit(tenantId, uid, 'pvgis', 60, 3_600_000);
  const p = req.data as PvgisParams;
  const cache: PvgisCache = {
    get: async (k) => { const s = await db.doc(`pvgis_cache/${encodeURIComponent(k)}`).get(); return s.exists ? (s.data() as YieldSource) : null; },
    set: async (k, v) => { await db.doc(`pvgis_cache/${encodeURIComponent(k)}`).set(v); },
  };
  return fetchPvgis({ lat: Number(p.lat), lon: Number(p.lon), tiltDeg: Number(p.tiltDeg), azimuthDeg: Number(p.azimuthDeg), lossesPct: Number(p.lossesPct) }, { fetch: (u, init) => fetch(u, init), now: () => new Date().toISOString(), cache, timeoutMs: 10_000, retries: 2 });
});

/** Claude bill extraction. Returns an unconfirmed suggestion; records a model_runs entry without document content. */
export const extractBill = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const { uid, tenantId } = await memberOf(req);
  const { base64, mediaType, leadId } = (req.data ?? {}) as { base64?: string; mediaType?: string; leadId?: string };
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
  if (typeof base64 !== 'string' || !allowed.includes(mediaType as (typeof allowed)[number])) throw new HttpsError('invalid-argument', 'JPEG, PNG, WebP or PDF required.');
  if (base64.length > 7_000_000) throw new HttpsError('invalid-argument', 'File too large (max ~5 MB).');
  await rateLimit(tenantId, uid, 'extractBill', 20, 3_600_000);
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  const r = await extractBillWithClaude(client, { base64, mediaType: mediaType as (typeof allowed)[number] });
  await db.collection(`tenants/${tenantId}/model_runs`).add({ kind: 'bill_extraction', lead_id: leadId ?? null, actor_uid: uid, at: FieldValue.serverTimestamp(), ok: r.ok, model: r.ok ? r.model : null, usage: r.ok ? r.usage : null, error: r.ok ? null : r.error });
  return r;
});

/** Append-only audit trail for client-written collections, with server timestamps and redaction. */
function auditTrigger(path: string, entity: string) {
  return onDocumentWritten(path, async (event) => {
    const before = event.data?.before.exists ? event.data.before.data() : null;
    const after = event.data?.after.exists ? event.data.after.data() : null;
    const tenantId = event.params.t as string;
    const actor = (after?.updated_by ?? before?.updated_by ?? 'unknown') as string;
    const action = `${entity}.${!before ? 'create' : !after ? 'delete' : 'update'}`;
    await writeAudit(store, { id: uuid(), tenant_id: tenantId, at: new Date().toISOString(), actor_uid: actor, action, entity, entity_id: event.document, before, after, request_id: event.id, reason: (after?.disqualification_reason ?? after?.lost_reason ?? null) as string | null });
  });
}
export const auditLeads = auditTrigger('tenants/{t}/leads/{id}', 'lead');
export const auditFollowups = auditTrigger('tenants/{t}/leads/{l}/followups/{id}', 'followup');
export const auditSurveys = auditTrigger('tenants/{t}/leads/{l}/surveys/{id}', 'survey');
export const auditTasks = auditTrigger('tenants/{t}/tasks/{id}', 'task');
export const auditPricebooks = auditTrigger('tenants/{t}/pricebooks/{id}', 'pricebook');
export const auditCatalog = auditTrigger('tenants/{t}/catalog/{id}', 'catalog');
export const auditTariffs = auditTrigger('tenants/{t}/tariffs/{id}', 'tariff');
export const auditMembers = auditTrigger('tenants/{t}/members/{id}', 'member');
export const auditApprovals = auditTrigger('tenants/{t}/approvals/{id}', 'approval');

// ---------- notifications (in-app now; Telegram/Zalo adapters are not configured in this version) ----------
/**
 * Real channel adapters are intentionally absent: messages routed to Telegram/Zalo stay in the outbox and are
 * marked "skipped" until adapters with credentials are added (see docs/NOTIFICATIONS.md). Nothing is sent.
 */
const CHANNEL_ADAPTERS: ChannelAdapter[] = [];

export const notifyOnActivity = onDocumentCreated('tenants/{t}/leads/{l}/activities/{id}', async (event) => {
  const a = event.data?.data() as Activity | undefined;
  if (a) await serverOnActivity(store, event.params.t as string, a, new Date().toISOString());
});
export const notifyOnTaskComment = onDocumentCreated('tenants/{t}/tasks/{task}/comments/{id}', async (event) => {
  const c = event.data?.data() as TaskComment | undefined;
  if (c) await serverOnTaskComment(store, event.params.t as string, c, new Date().toISOString());
});
export const notifyOnTaskWrite = onDocumentWritten('tenants/{t}/tasks/{id}', async (event) => {
  const before = event.data?.before.exists ? (event.data.before.data() as Task) : null;
  const after = event.data?.after.exists ? (event.data.after.data() as Task) : null;
  if (after) await serverOnTaskWrite(store, event.params.t as string, before, after, after.updated_by, new Date().toISOString());
});
export const notifyOnLeadAssign = onDocumentWritten('tenants/{t}/leads/{id}', async (event) => {
  const before = event.data?.before.exists ? (event.data.before.data() as Lead) : null;
  const after = event.data?.after.exists ? (event.data.after.data() as Lead) : null;
  if (before && after) await serverOnLeadAssign(store, event.params.t as string, before, after, after.updated_by, new Date().toISOString());
});
export const dispatchOutboxScheduled = onSchedule({ schedule: 'every 5 minutes', timeZone: 'Asia/Ho_Chi_Minh' }, async () => {
  const tenants = await db.collection('tenants').get();
  for (const t of tenants.docs) await dispatchOutbox(store, t.id, CHANNEL_ADAPTERS, new Date().toISOString());
});
export const dispatchOutboxNow = onCall(async (req) => {
  const { tenantId, member } = await memberOf(req);
  if (!['manager', 'admin'].includes(member.role)) throw new HttpsError('permission-denied', 'Managers only.');
  return dispatchOutbox(store, tenantId, CHANNEL_ADAPTERS, new Date().toISOString());
});
export const notifyOnDispute = onDocumentWritten('tenants/{t}/disputes/{id}', async (event) => {
  const before = event.data?.before.exists ? (event.data.before.data() as Dispute) : null;
  const after = event.data?.after.exists ? (event.data.after.data() as Dispute) : null;
  if (after) await serverOnDispute(store, event.params.t as string, before, after, new Date().toISOString());
});
export const auditDisputes = auditTrigger('tenants/{t}/disputes/{id}', 'dispute');

// ---------- document sync (Google Drive / OneDrive adapters are not configured in this version) ----------
/** Real storage adapters need OAuth credentials (docs/DOCUMENT_SYNC.md); until then records are marked skipped. */
const STORAGE_ADAPTERS: StorageAdapter[] = [];
let pdfFonts: { regular: Uint8Array; bold: Uint8Array } | null = null;
const fonts = () => (pdfFonts ??= {
  regular: new Uint8Array(readFileSync(fileURLToPath(new URL('./fonts/DejaVuSans.ttf', import.meta.url)))),
  bold: new Uint8Array(readFileSync(fileURLToPath(new URL('./fonts/DejaVuSans-Bold.ttf', import.meta.url)))),
});
export const syncLeadDocuments = onCall({ timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  const { uid, tenantId, member } = await memberOf(req);
  const leadId = (req.data as { leadId?: unknown })?.leadId;
  if (typeof leadId !== 'string' || !leadId) throw new HttpsError('invalid-argument', 'leadId is required.');
  const lead = (await db.doc(`tenants/${tenantId}/leads/${leadId}`).get()).data() as Lead | undefined;
  if (!lead) throw new HttpsError('not-found', 'Lead not found.');
  const seesAll = ['manager', 'admin', 'cfo'].includes(member.role);
  if (!seesAll && lead.owner_uid !== uid && !lead.assignee_uids.includes(uid)) throw new HttpsError('permission-denied', 'No access to this lead.');
  await rateLimit(tenantId, uid, 'syncLeadDocuments', 30, 3_600_000);
  return serverSyncLeadDocuments(store, tenantId, leadId, { adapters: STORAGE_ADAPTERS, renderPdf: (q) => renderQuotePdf(q, fonts(), 'customer'), actor: { uid, displayName: member.display_name, role: member.role }, now: new Date().toISOString() });
});
