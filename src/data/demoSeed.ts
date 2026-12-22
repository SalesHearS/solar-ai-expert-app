/** Seeds DEMO mode with a tenant, one user per role and the labelled DEMO catalog/pricebook/tariffs. */
import type { DocStore } from './store';
import type { Consent, LeadStatus, Member, Role } from '../domain/types';
import { DEFAULT_ROUTES } from '../domain/notify';
import { emptySurvey, type Survey } from '../domain/survey';
import { localDate } from '../engine/time';
import { SalesService, demoServerApi, type Session } from './service';
import { DEMO_BESS, DEMO_BOS_SKU, DEMO_INVERTERS, DEMO_MODULES, DEMO_MOUNTING_SKU, DEMO_PRICEBOOK, DEMO_TARIFFS, demoYield } from '../fixtures/demo';
import type { CatalogDoc, PricebookDoc, TariffDoc } from '../domain/server';

export const DEMO_TENANT = 'demo-tenant';
export const DEMO_USERS: Array<{ uid: string; role: Role; name: string }> = [
  { uid: 'demo-sales-1', role: 'sales', name: 'Demo Sales An' },
  { uid: 'demo-sales-2', role: 'sales', name: 'Demo Sales Binh' },
  { uid: 'demo-engineer', role: 'engineer', name: 'Demo Engineer' },
  { uid: 'demo-cfo', role: 'cfo', name: 'Demo CFO' },
  { uid: 'demo-manager', role: 'manager', name: 'Demo Manager' },
  { uid: 'demo-csmo', role: 'manager', name: 'Demo CSMO (Sales & Marketing lead)' },
  { uid: 'demo-admin', role: 'admin', name: 'Demo Admin' },
];

export async function seedDemo(store: DocStore, now: string): Promise<void> {
  if (await store.get(`tenants/${DEMO_TENANT}`)) {
    // Devices seeded by an older build get any DEMO users added since (e.g. Demo CSMO).
    for (const u of DEMO_USERS) {
      if (!(await store.get(`tenants/${DEMO_TENANT}/members/${u.uid}`))) await store.set(`tenants/${DEMO_TENANT}/members/${u.uid}`, { uid: u.uid, tenant_id: DEMO_TENANT, email: `${u.uid}@demo.invalid`, display_name: u.name, role: u.role, active: true } satisfies Member);
    }
    return;
  }
  await store.set(`tenants/${DEMO_TENANT}`, { id: DEMO_TENANT, name: 'Demo Solar Co. (synthetic)', demo: true, created_at: now });
  for (const u of DEMO_USERS) {
    const m: Member = { uid: u.uid, tenant_id: DEMO_TENANT, email: `${u.uid}@demo.invalid`, display_name: u.name, role: u.role, active: true };
    await store.set(`tenants/${DEMO_TENANT}/members/${u.uid}`, m);
  }
  const approved = { approved: true, approved_by: 'demo-engineer', approved_at: now };
  for (const s of [...DEMO_MODULES, ...DEMO_INVERTERS, ...DEMO_BESS]) {
    const c: CatalogDoc = { tenant_id: DEMO_TENANT, sku: s.sku, category: s.category, spec: s, ...approved };
    await store.set(`tenants/${DEMO_TENANT}/catalog/${s.sku}`, c);
  }
  await store.set(`tenants/${DEMO_TENANT}/catalog/${DEMO_MOUNTING_SKU}`, { tenant_id: DEMO_TENANT, sku: DEMO_MOUNTING_SKU, category: 'mounting', spec: null, ...approved } satisfies CatalogDoc);
  await store.set(`tenants/${DEMO_TENANT}/catalog/${DEMO_BOS_SKU}`, { tenant_id: DEMO_TENANT, sku: DEMO_BOS_SKU, category: 'bos', spec: null, ...approved } satisfies CatalogDoc);
  const pb: PricebookDoc = { ...DEMO_PRICEBOOK, tenant_id: DEMO_TENANT, created_at: now, created_by: 'demo-cfo', updated_at: now, updated_by: 'demo-cfo', schema_version: 1 };
  await store.set(`tenants/${DEMO_TENANT}/pricebooks/${DEMO_PRICEBOOK.id}@${DEMO_PRICEBOOK.version}`, pb);
  for (const t of DEMO_TARIFFS) await store.set(`tenants/${DEMO_TENANT}/tariffs/${t.id}`, { tenant_id: DEMO_TENANT, id: t.id, tariff: t } satisfies TariffDoc);
  // DEMO only: route notifications to SIMULATED Telegram/Zalo destinations (no tokens, nothing leaves the browser).
  await store.set(`tenants/${DEMO_TENANT}/settings/notification_routes`, {
    telegram: { ...DEFAULT_ROUTES.telegram, enabled: true, simulated: true, project_chats: { '*': 'SIMULATED-telegram-project-chat' } },
    zalo: { ...DEFAULT_ROUTES.zalo, enabled: true, simulated: true, sales_group_id: 'SIMULATED-zalo-sales-group' },
  });
  // DEMO only: file documents to a SIMULATED Google Drive (switchable to simulated OneDrive by an admin).
  // DEMO thresholds for showing the flow only; the real numbers come from the CFO.
  await store.set(`tenants/${DEMO_TENANT}/settings/commercial_policy`, { max_discount_pct: 5, min_margin_pct: 10, version: 'DEMO-1', demo: true, set_by: 'demo-seed', set_at: '2026-12-21T00:00:00.000Z' });
  await store.set(`tenants/${DEMO_TENANT}/settings/document_storage`, { provider: 'gdrive', simulated: true, root_folder_name: 'Solar AI Expert (DEMO)' });
}

/**
 * Optional sample pipeline for the DEMO (button on the dashboard): synthetic customers across every stage,
 * created through the normal service so status history, activities, follow-ups, tasks, comments,
 * notifications and real issued quotes exist exactly as they would for real users. Names end in "(sample)".
 */
export async function seedSamplePipeline(store: DocStore, now: () => string): Promise<number> {
  if (await store.get(`tenants/${DEMO_TENANT}/settings/sample_pipeline`)) return 0;
  const svc = (uid: string) => {
    const u = DEMO_USERS.find((x) => x.uid === uid)!;
    const session: Session = { uid, tenantId: DEMO_TENANT, role: u.role, displayName: u.name, email: `${uid}@demo.invalid` };
    return new SalesService(store, session, demoServerApi(store, () => session, now), now);
  };
  const consent = (by: string): Consent => ({ given: true, purpose_text: 'Sample consent (synthetic)', method: 'written', recorded_at: now(), recorded_by: by });
  const samples: Array<{ by: string; name: string; phone: string; source: string; path: LeadStatus[]; quote?: boolean; reason?: string }> = [
    { by: 'demo-sales-1', name: 'Nguyễn Thị Hoa (sample)', phone: '0999 000 101', source: 'Facebook', path: ['qualified', 'surveyed', 'quoted'], quote: true },
    { by: 'demo-sales-1', name: 'Trần Minh Khoa (sample)', phone: '0999 000 102', source: 'Referral', path: ['qualified', 'surveyed', 'quoted', 'negotiating'], quote: true },
    { by: 'demo-sales-1', name: 'Lê Văn Phúc (sample)', phone: '0999 000 103', source: 'Website', path: ['qualified'] },
    { by: 'demo-sales-1', name: 'Phạm Thu Trang (sample)', phone: '0999 000 104', source: 'Facebook', path: ['qualified', 'surveyed', 'quoted', 'won'], quote: true },
    { by: 'demo-sales-2', name: 'Hoàng Gia Bảo (sample)', phone: '0999 000 105', source: 'Zalo', path: [] },
    { by: 'demo-sales-2', name: 'Võ Thanh Tâm (sample)', phone: '0999 000 106', source: 'Referral', path: ['qualified', 'lost'], reason: 'Chose a cheaper competitor' },
    { by: 'demo-sales-2', name: 'Đặng Quốc Huy (sample)', phone: '0999 000 107', source: 'Website', path: ['qualified', 'surveyed'] },
    { by: 'demo-sales-2', name: 'Bùi Ngọc Ánh (sample)', phone: '0999 000 108', source: 'Event', path: ['disqualified'], reason: 'Rented roof, owner refuses' },
  ];
  let n = 0;
  for (const smp of samples) {
    const s = svc(smp.by);
    const lead = await s.createLead({ customer_name: smp.name, phone: smp.phone, lead_source: smp.source, address: 'Sample address, Thu Duc, HCMC' }, { acknowledgedDuplicates: true, consent: consent(smp.by) });
    await s.addActivity(lead.id, 'call', 'First call: interested in cutting the daytime bill (sample)', true);
    for (const st of smp.path) {
      if (st === 'quoted' && smp.quote) {
        await s.saveSurvey(sampleSurvey(lead.id, smp.by, now()));
        await s.issueQuote(lead.id, 30);
        continue;
      }
      await s.changeStatus(lead.id, st, ['lost', 'disqualified'].includes(st) ? smp.reason ?? 'Sample reason' : null);
    }
    if (!['won', 'lost', 'disqualified'].includes(smp.path[smp.path.length - 1] ?? 'new')) await s.scheduleFollowup(lead.id, { kind: 'routine', offsetDays: 3 }, 'Routine follow-up (sample)');
    n++;
  }
  const mgr = svc('demo-manager');
  const leads = await mgr.listLeads();
  const hoa = leads.find((l) => l.customer_name.startsWith('Nguyễn Thị Hoa'))!;
  const today = localDate(now());
  const t1 = await mgr.createTask({ title: 'Confirm roof structure photos (sample)', assignee_uid: 'demo-engineer', due_local_date: today, priority: 'high', lead_id: hoa.id, checklist: ['Rafter spacing', 'Roof sheet condition'] });
  await svc('demo-engineer').addTaskComment(t1.id, 'On it; @Demo Manager I will visit tomorrow morning.');
  await mgr.createTask({ title: 'Call back about financing (sample)', assignee_uid: 'demo-sales-1', due_local_date: '2026-01-05', priority: 'normal', lead_id: hoa.id, checklist: [] });
  await mgr.createTask({ title: 'Prepare negotiation pack (sample)', assignee_uid: 'demo-sales-1', due_local_date: today, priority: 'urgent', lead_id: leads.find((l) => l.customer_name.startsWith('Trần Minh Khoa'))!.id, checklist: [] });
  await svc('demo-sales-1').addActivity(hoa.id, 'note', 'Customer asked about battery backup; @Demo Engineer please advise (sample)', true, { resolveMentions: true });
  await store.set(`tenants/${DEMO_TENANT}/settings/sample_pipeline`, { seeded_at: now(), leads: n });
  return n;
}

function sampleSurvey(leadId: string, owner: string, now: string): Survey {
  const s = emptySurvey(`S-${leadId}`, DEMO_TENANT, leadId, owner, now);
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return {
    ...s, status: 'complete',
    site: { ...s.site, address: 'Sample address, Thu Duc, HCMC', lat: 10.85, lon: 106.77, buildingType: 'house', phase: 1 },
    roofPlanes: [{ id: 'P1', label: 'South roof', geometry: { kind: 'rect', lengthM: 10, widthM: 6 }, tiltDeg: 10, azimuthDeg: 180, material: 'metal', setbackM: 0.5, obstacles: [{ x: 4, y: 3, w: 0.8, h: 0.8, label: 'Vent' }], corridors: [], shadingLoss: 0.03, measurementSource: 'tape_measured', confidence: 0.9 }],
    tariffId: 'DEMO-RES-TIERED',
    bills: days.map((d, m) => ({ id: `b${m}`, periodStart: `2026-${String(m + 1).padStart(2, '0')}-01`, periodEnd: `2026-${String(m + 1).padStart(2, '0')}-${d}`, kwh: 550 + 10 * m, totalVnd: 1_700_000, tariffId: 'DEMO-RES-TIERED', source: 'manual' as const, ocrConfidence: null, confirmedBy: owner, confirmedAt: now })),
    yields: { P1: demoYield(10.85, 106.77, 10, 180) },
  };
}
