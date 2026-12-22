import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { demoWorld, surveyFor } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';
import { verifyQuote, QuoteBlockedError, type QuoteVersion } from '../../src/domain/quote';
import { serverIssueQuote, serverRunReminders } from '../../src/domain/server';
import { renderQuotePdf } from '../../src/domain/pdf';
import { DEFAULT_FINANCE, DEFAULT_TEMPS, DEMO_PRICEBOOK } from '../../src/fixtures/demo';
import { ENGINE_VERSION } from '../../src/engine/version';
import type { PricebookDoc } from '../../src/domain/server';

const tp = `tenants/${DEMO_TENANT}`;

async function setup() {
  const w = await demoWorld();
  const sales = w.as('demo-sales-1', 'sales');
  const lead = await sales.createLead({ customer_name: 'Nguyễn Thị Hoa', phone: '0901 234 567', address: '12 Lê Lợi, Quận 1' }, { acknowledgedDuplicates: false, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
  await sales.saveSurvey(surveyFor(lead.id, 'demo-sales-1', w.clock.now()));
  return { ...w, sales, lead };
}

describe('quote issuance (server logic)', () => {
  it('issues a hashed, frozen snapshot with all required report fields', async () => {
    const { sales, lead } = await setup();
    const q = await sales.issueQuote(lead.id, 30);
    const s = q.snapshot;
    expect(s.version).toBe(1);
    expect(s.report_id).toMatch(/^SAE-20261221-[0-9A-F]{8}-V1$/);
    expect(s).toMatchObject({ issued_by_uid: 'demo-sales-1', engine_version: ENGINE_VERSION, pricebook: { id: 'DEMO-PB', demo: true }, demo: true, valid_until_local_date: '2027-01-20' });
    expect(s.site.lat).toBe(10.78);
    expect(s.assumptions.length).toBeGreaterThan(3);
    expect(s.source_manifest.map((m) => m.item)).toEqual(expect.arrayContaining(['Pricebook', 'Tariff', 'Equipment datasheets']));
    expect(s.disclaimer).toMatch(/preliminary advisory design/);
    expect(q.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.isFrozen(q.snapshot.options)).toBe(true);
    expect(await verifyQuote(q)).toBe(true);
    expect(await verifyQuote({ ...q, snapshot: { ...q.snapshot, customer: { ...q.snapshot.customer, name: 'Tampered' } } })).toBe(false);
    expect((await sales.getLead(lead.id))!.status).toBe('quoted');
    // ESG: avoided CO2 per option is frozen into the snapshot with the factor used
    expect(s.esg!.gridFactor.tCo2PerMWh).toBe(0.6187);
    const bal = s.options.find((o) => o.tier === 'balanced')!.design!;
    const co2 = s.esg!.perTier.find((x) => x.tier === 'balanced')!.co2!;
    expect(co2.tPerYear).toBeCloseTo(Math.round(bal.energy.annualSelfKwh * 0.6187 / 100) / 10, 5);
  });

  it('a pricebook change after issue does not alter the issued snapshot; a revision is a new version', async () => {
    const { store, sales, lead } = await setup();
    const q1 = await sales.issueQuote(lead.id, 30);
    const stored1 = await store.get<QuoteVersion>(`${tp}/quotes/${lead.id}/versions/1`);
    // CFO publishes a new, more expensive approved pricebook that supersedes the old one
    const newer: PricebookDoc = { ...(await store.get<PricebookDoc>(`${tp}/pricebooks/DEMO-PB@${DEMO_PRICEBOOK.version}`))!, version: '2026.12-demo-b', validFrom: '2026-12-20', items: DEMO_PRICEBOOK.items.map((i) => ({ ...i, unitSell: i.unitSell * 2 })) };
    await store.set(`${tp}/pricebooks/DEMO-PB@2026.12-demo-b`, newer);
    const q2 = await sales.issueQuote(lead.id, 30);
    expect(q2.snapshot.version).toBe(2);
    expect(q2.snapshot.pricebook.version).toBe('2026.12-demo-b');
    const again1 = await store.get<QuoteVersion>(`${tp}/quotes/${lead.id}/versions/1`);
    expect(again1).toEqual(stored1);
    expect(again1!.content_hash).toBe(q1.content_hash);
    expect(await verifyQuote(again1!)).toBe(true);
    expect(q2.snapshot.options[1]!.design!.capex.totalVnd).toBeGreaterThan(q1.snapshot.options[1]!.design!.capex.totalVnd);
  });

  it('concurrent issuance yields unique versions, each audited', async () => {
    const { store, lead, clock } = await setup();
    const actor = { uid: 'demo-sales-1', displayName: 'S', role: 'sales' };
    const results = await Promise.all(Array.from({ length: 4 }, () => serverIssueQuote(store, { tenantId: DEMO_TENANT, leadId: lead.id, actor, now: clock.now(), validityDays: 30, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS, allowDemo: true })));
    expect(new Set(results.map((r) => r.snapshot.version))).toEqual(new Set([1, 2, 3, 4]));
    const audits = (await store.list<{ action: string }>(`${tp}/audit_events`)).filter((a) => a.action === 'quote.issue');
    expect(audits).toHaveLength(4);
    expect((await store.list(`${tp}/approvals`)).length).toBe(8);
  });

  it('is blocked without consent, with DEMO data in production mode, or with a missing/expired pricebook', async () => {
    const { store, sales, lead, clock, as } = await setup();
    const actor = { uid: 'demo-sales-1', displayName: 'S', role: 'sales' };
    const base = { tenantId: DEMO_TENANT, leadId: lead.id, actor, now: clock.now(), validityDays: 30, finance: DEFAULT_FINANCE, temps: DEFAULT_TEMPS };
    await expect(serverIssueQuote(store, { ...base, allowDemo: false })).rejects.toThrow(/DEMO data cannot be used/);
    const other = await sales.createLead({ customer_name: 'No Consent', phone: '0912345678' }, { acknowledgedDuplicates: true, consent: null });
    await sales.saveSurvey(surveyFor(other.id, 'demo-sales-1', clock.now()));
    await expect(serverIssueQuote(store, { ...base, leadId: other.id, allowDemo: true })).rejects.toThrow(/consent/);
    await as('demo-cfo', 'cfo').retirePricebook(`DEMO-PB@${DEMO_PRICEBOOK.version}`);
    const err = await serverIssueQuote(store, { ...base, allowDemo: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuoteBlockedError);
    expect(String((err as Error).message)).toMatch(/No pricebook selected/);
  });

  it('renders customer and internal PDFs with Unicode text, report ID and hash', async () => {
    const { sales, lead } = await setup();
    const q = await sales.issueQuote(lead.id, 30);
    const fonts = { regular: new Uint8Array(readFileSync('public/fonts/DejaVuSans.ttf')), bold: new Uint8Array(readFileSync('public/fonts/DejaVuSans-Bold.ttf')) };
    for (const edition of ['customer', 'internal'] as const) {
      const bytes = await renderQuotePdf(q, fonts, edition);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
      expect(doc.getTitle()).toContain(q.snapshot.report_id);
      expect(doc.getSubject()).toBe(`SHA-256 ${q.content_hash}`);
      expect(bytes.length).toBeGreaterThan(10_000);
      if (process.env.PDF_OUT) (await import('node:fs')).writeFileSync(`${process.env.PDF_OUT}/${edition}.pdf`, bytes);
    }
  });
});

describe('reminder scheduler (server logic)', () => {
  it('notifies due follow-ups once, even across repeated runs', async () => {
    const { store, sales, lead, clock } = await setup();
    await sales.scheduleFollowup(lead.id, { kind: 'routine', offsetDays: 3 }, 'Call back');
    expect((await serverRunReminders(store, DEMO_TENANT, clock.now())).notified).toBe(0); // not yet due
    clock.advance(4 * 86400000);
    const r1 = await serverRunReminders(store, DEMO_TENANT, clock.now());
    const r2 = await serverRunReminders(store, DEMO_TENANT, clock.now());
    expect(r1.notified).toBe(1);
    expect(r2).toMatchObject({ notified: 0, skippedAlreadySent: 1 });
    expect(await store.list(`${tp}/notifications`)).toHaveLength(1);
  });
  it('won leads stop routine reminders', async () => {
    const { sales, lead, clock, store } = await setup();
    await sales.scheduleFollowup(lead.id, { kind: 'routine', offsetDays: 7 }, '');
    await sales.changeStatus(lead.id, 'qualified', null);
    await sales.changeStatus(lead.id, 'surveyed', null);
    await sales.changeStatus(lead.id, 'quoted', null);
    await sales.changeStatus(lead.id, 'won', null);
    clock.advance(10 * 86400000);
    expect((await serverRunReminders(store, DEMO_TENANT, clock.now())).notified).toBe(0);
    expect((await sales.listFollowups(lead.id))[0]!.status).toBe('suppressed');
  });
});
