/**
 * Trusted server operations, written against DocStore so they run in Cloud Functions (Admin SDK adapter)
 * and, in DEMO mode only, in the browser. In Firebase mode clients cannot perform these writes (Rules deny).
 */
import type { DocStore } from '../data/store';
import { AlreadyExistsError } from '../data/store';
import type { BessSpec, EquipmentSpec, InverterSpec, ModuleSpec } from '../engine/equipment';
import type { Pricebook } from '../engine/pricebook';
import type { Tariff } from '../engine/tariff';
import { generateOptions, type FinanceAssumptions } from '../engine/candidates';
import { localDate } from '../engine/time';
import type { SiteTemperatures } from '../engine/electrical';
import { auditEvent } from './audit';
import { uuid } from './canonical';
import { issueQuote, QuoteBlockedError, type QuoteVersion, type SourceManifestEntry } from './quote';
import { buildEngineInput, type Survey } from './survey';
import { runScheduler, idempotencyKey } from './followup';
import type { Followup, Lead, LeadStatus } from './types';

export interface Actor { uid: string; displayName: string; role: string }

export const tenantPath = (t: string) => `tenants/${t}`;

export interface CatalogDoc { tenant_id: string; sku: string; category: string; spec: EquipmentSpec | null; approved: boolean; approved_by: string | null; approved_at: string | null }
export interface TariffDoc { tenant_id: string; id: string; tariff: Tariff }
export type PricebookDoc = Pricebook & { tenant_id: string; created_at: string; created_by: string; updated_at: string; updated_by: string; schema_version: number };
export interface QuoteHeader { id: string; tenant_id: string; lead_id: string; owner_uid: string; assignee_uids: string[]; latest_version: number; latest_hash: string; latest_report_id: string; demo: boolean; updated_at: string }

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
  const tariffDoc = survey.tariffId ? await store.get<TariffDoc>(`${tp}/tariffs/${survey.tariffId}`) : null;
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

export interface IssueRequest { tenantId: string; leadId: string; actor: Actor; now: string; validityDays: number; finance: FinanceAssumptions; temps: SiteTemperatures; allowDemo: boolean; hourlyPvPerKwp?: number[] | null }

export async function serverIssueQuote(store: DocStore, r: IssueRequest): Promise<QuoteVersion> {
  const tp = tenantPath(r.tenantId);
  const lead = await store.get<Lead>(`${tp}/leads/${r.leadId}`);
  if (!lead) throw new QuoteBlockedError(['lead not found']);
  const surveys = await store.list<Survey>(`${tp}/leads/${r.leadId}/surveys`);
  const survey = surveys.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  if (!survey) throw new QuoteBlockedError(['no survey saved for this lead']);
  const asOf = localDate(r.now);
  const ctx = await prepareEngine(store, r.tenantId, survey, asOf, r.finance, r.temps, r.hourlyPvPerKwp ?? null);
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
      assumptions, sourceManifest: manifest, consentGiven: !!lead.consent?.given, allowDemo: r.allowDemo,
      requiresApproval: true,
    });
    try {
      await store.create(`${headerPath}/versions/${qv.snapshot.version}`, qv);
    } catch (e) {
      if (e instanceof AlreadyExistsError) continue; // concurrent issuance took this number; recompute
      throw e;
    }
    const header: QuoteHeader = { id: r.leadId, tenant_id: r.tenantId, lead_id: r.leadId, owner_uid: lead.owner_uid, assignee_uids: lead.assignee_uids, latest_version: qv.snapshot.version, latest_hash: qv.content_hash, latest_report_id: qv.snapshot.report_id, demo: qv.snapshot.demo, updated_at: r.now };
    const prevHeader = await store.get<QuoteHeader>(headerPath);
    if (!prevHeader || prevHeader.latest_version < header.latest_version) await store.set(headerPath, header);
    await writeAudit(store, { id: uuid(), tenant_id: r.tenantId, at: r.now, actor_uid: r.actor.uid, action: 'quote.issue', entity: 'quote_version', entity_id: `${r.leadId}/v${qv.snapshot.version}`, after: { report_id: qv.snapshot.report_id, hash: qv.content_hash, pricebook: qv.snapshot.pricebook, engine: qv.snapshot.engine_version }, request_id: uuid() });
    for (const kind of ['commercial', 'technical'] as const) {
      const id = `${r.leadId}-v${qv.snapshot.version}-${kind}`;
      await store.set(`${tp}/approvals/${id}`, { id, tenant_id: r.tenantId, kind, status: 'pending', quote_id: r.leadId, version: qv.snapshot.version, report_id: qv.snapshot.report_id, requested_by: r.actor.uid, requested_at: r.now, decided_by: null, decided_at: null, decision_note: null, updated_at: r.now, updated_by: r.actor.uid });
    }
    return qv;
  }
  throw new Error('Could not allocate a quote version after 5 attempts.');
}

export interface ReminderRunResult { notified: number; suppressed: number; skippedAlreadySent: number }

/** Idempotent reminder run for one tenant. Notification doc id = idempotency key; create() fails if it exists. */
export async function serverRunReminders(store: DocStore, tenantId: string, now: string): Promise<ReminderRunResult> {
  const tp = tenantPath(tenantId);
  const leads = await store.list<Lead>(`${tp}/leads`);
  const statusMap = new Map<string, LeadStatus>(leads.map((l) => [l.id, l.status]));
  const followups: Followup[] = [];
  for (const l of leads) followups.push(...(await store.list<Followup>(`${tp}/leads/${l.id}/followups`)));
  const sentKeys = new Set((await store.list<{ idempotency_key: string }>(`${tp}/notifications`)).map((n) => n.idempotency_key));
  const res = runScheduler(now, followups, statusMap, sentKeys);
  let notified = 0;
  let skipped = res.skippedAlreadySent;
  for (const n of res.toNotify) {
    const id = n.key.replace(/[^A-Za-z0-9_-]/g, '_');
    try {
      await store.create(`${tp}/notifications/${id}`, { id, tenant_id: tenantId, idempotency_key: n.key, followup_id: n.followup_id, lead_id: n.lead_id, recipient_uid: n.recipient_uid, created_at: now, channel: 'in_app', read_at: null });
      notified++;
    } catch (e) {
      if (e instanceof AlreadyExistsError) skipped++;
      else throw e;
    }
  }
  for (const id of res.toSuppress) {
    const f = followups.find((x) => x.id === id)!;
    await store.update(`${tp}/leads/${f.lead_id}/followups/${id}`, { status: 'suppressed', updated_at: now, updated_by: 'system' });
  }
  if (notified || res.toSuppress.length) await writeAudit(store, { id: uuid(), tenant_id: tenantId, at: now, actor_uid: 'system:scheduler', action: 'reminders.run', entity: 'tenant', entity_id: tenantId, after: { notified, suppressed: res.toSuppress.length, keys: res.toNotify.map((n) => idempotencyKey({ tenant_id: tenantId, id: n.followup_id, due_local_date: n.key.split(':').pop()! })) }, request_id: uuid() });
  return { notified, suppressed: res.toSuppress.length, skippedAlreadySent: skipped };
}
