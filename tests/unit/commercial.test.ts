import { demoWorld, fixedClock, surveyFor } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';
import { checkCommercial, validatePolicy, type CommercialPolicy } from '../../src/domain/commercial';
import type { OptionSnapshot } from '../../src/domain/quote';
import type { ApprovalRecord } from '../../src/data/service';

const tp = `tenants/${DEMO_TENANT}`;
const opt = (tier: string, total: number, vat: number, discount: number, margin: number) => ({ tier, design: { capex: { totalVnd: total, vatVnd: vat, discountVnd: discount }, internal: { marginVnd: margin } } }) as unknown as OptionSnapshot;
const policy: CommercialPolicy = { max_discount_pct: 5, min_margin_pct: 10, version: 'P1', demo: false, set_by: 'cfo', set_at: '2026-12-21T00:00:00.000Z' };

describe('CFO commercial policy check', () => {
  it('flags discount above the limit and margin below the floor, per option; no policy means CFO for everything', () => {
    // pre-discount 100M, discount 4M = 4%; net 96M − 8.8M VAT; margin 15M → 17.17%
    expect(checkCommercial([opt('balanced', 96_000_000, 8_800_000, 4_000_000, 15_000_000)], policy)).toMatchObject({ needs_cfo: false, reasons: [], options: [{ discount_pct: 4, margin_pct: 17.2 }] });
    const bad = checkCommercial([opt('economy', 90_000_000, 8_000_000, 10_000_000, 5_000_000)], policy);
    expect(bad.needs_cfo).toBe(true);
    expect(bad.reasons).toEqual(['economy: discount 10% is above the 5% limit.', 'economy: margin 6.1% is below the 10% floor.']);
    expect(checkCommercial([opt('balanced', 96_000_000, 8_800_000, 0, 15_000_000)], null)).toMatchObject({ needs_cfo: true, policy_version: null });
    expect(validatePolicy({ max_discount_pct: 60, min_margin_pct: 90 })).toHaveLength(2);
  });
});

describe('quote issuance with discount and the CFO policy', () => {
  const setup = async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const sales = w.as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Lâm Quốc Bảo', phone: '0918 000 777' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
    await sales.saveSurvey(surveyFor(lead.id, 'demo-sales-1', w.clock.now()));
    return { w, sales, lead };
  };
  const commercialOf = async (w: Awaited<ReturnType<typeof demoWorld>>, leadId: string, v: number) => (await w.store.get<ApprovalRecord>(`${tp}/approvals/${leadId}-v${v}-commercial`))!;

  it('within policy: commercial approval is recorded as approved by policy; technical stays with the engineer', async () => {
    const { w, sales, lead } = await setup();
    await sales.issueQuote(lead.id, 30);
    const c = await commercialOf(w, lead.id, 1);
    expect(c).toMatchObject({ status: 'approved', decided_by: 'policy:DEMO-1', discount_vnd: 0 });
    expect(c.decision_note).toMatch(/DEMO thresholds/);
    expect((await w.store.get<ApprovalRecord>(`${tp}/approvals/${lead.id}-v1-technical`))!.status).toBe('pending');
    await expect(w.as('demo-cfo', 'cfo').decideApproval(c.id, 'commercial', false, 'too late')).rejects.toThrow(/already decided/);
  });

  it('a discount over the limit goes to the CFO with reasons and a notification; the discount is in the immutable quote', async () => {
    const { w, sales, lead } = await setup();
    await expect(sales.issueQuote(lead.id, 30, undefined, { vnd: 3_000_000, reason: '' })).rejects.toThrow(/needs a reason/);
    await expect(sales.issueQuote(lead.id, 30, undefined, { vnd: -5, reason: 'oops oops' })).rejects.toThrow(/non-negative/);
    const qv = await sales.issueQuote(lead.id, 30, undefined, { vnd: 3_000_000, reason: 'Matching a competitor quote' });
    const bal = qv.snapshot.options.find((o) => o.tier === 'balanced')!.design!;
    expect(bal.capex.discountVnd).toBe(3_000_000);
    const c = await commercialOf(w, lead.id, 1);
    expect(c.status).toBe('pending');
    expect(c.policy_check!.needs_cfo).toBe(true);
    expect(c.policy_check!.reasons.some((r) => /above the 5% limit/.test(r))).toBe(true);
    expect(c.discount_reason).toBe('Matching a competitor quote');
    const cfo = w.as('demo-cfo', 'cfo');
    expect((await cfo.inbox()).notifications.some((n) => (n.title ?? '').startsWith('CFO approval needed'))).toBe(true);
    await expect(sales.decideApproval(c.id, 'commercial', true, 'self approve')).rejects.toThrow(/Only the CFO/);
    await cfo.decideApproval(c.id, 'commercial', true, 'Approved for this customer');
    expect((await commercialOf(w, lead.id, 1)).status).toBe('approved');
  });

  it('a discount above 50% of an option is refused before anything is issued', async () => {
    const { sales, lead } = await setup();
    const v1 = await sales.issueQuote(lead.id, 30);
    const eco = v1.snapshot.options.find((o) => o.tier === 'economy')!.design!.capex.totalVnd;
    await expect(sales.issueQuote(lead.id, 30, undefined, { vnd: Math.floor(eco * 0.6), reason: 'Way too much discount' })).rejects.toThrow(/more than 50% of the economy/);
    expect(await sales.listQuoteVersions(lead.id)).toHaveLength(1);
  });

  it('only the CFO or an admin sets the policy; without one every quote needs the CFO', async () => {
    const { w, sales, lead } = await setup();
    await expect(w.as('demo-manager', 'manager').setCommercialPolicy({ max_discount_pct: 50, min_margin_pct: 0 })).rejects.toThrow(/Only the CFO/);
    await expect(w.as('demo-cfo', 'cfo').setCommercialPolicy({ max_discount_pct: 70, min_margin_pct: 0 })).rejects.toThrow(/between 0 and 50/);
    const p = await w.as('demo-cfo', 'cfo').setCommercialPolicy({ max_discount_pct: 3, min_margin_pct: 25 });
    expect(p).toMatchObject({ demo: false, set_by: 'demo-cfo' });
    await sales.issueQuote(lead.id, 30);
    expect((await commercialOf(w, lead.id, 1)).policy_check!.reasons.some((r) => /below the 25% floor/.test(r))).toBe(true);
    await w.store.set(`${tp}/settings/commercial_policy`, { removed: true });
    await sales.issueQuote(lead.id, 30);
    expect((await commercialOf(w, lead.id, 2)).policy_check!.reasons[0]).toMatch(/No CFO commercial policy/);
  });
});
