import { demoWorld, fixedClock, surveyFor } from './helpers';
import { DEFAULT_FINANCE } from '../../src/fixtures/demo';

const base = { years: 25, discountRatePct: 9, priceEscalationPct: 2, pvDegradationPctPerYear: 0.4, opexPctOfCapexPerYear: 1, opexEscalationPct: 2, contingencyPct: 3, assumedDaytimeLoadShare: 0.6, inverterReplacementYear: 12 };

describe('CFO finance settings', () => {
  it('defaults until the CFO sets them; only CFO/admin may set; ranges enforced', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const cfo = w.as('demo-cfo', 'cfo');
    const sales = w.as('demo-sales-1', 'sales');
    expect(await cfo.getFinance()).toMatchObject({ set: false, finance: DEFAULT_FINANCE });
    await expect(sales.setFinance(base)).rejects.toThrow(/Only the CFO or an admin/);
    await expect(cfo.setFinance({ ...base, years: 40 })).rejects.toThrow(/out of range/);
    await expect(cfo.setFinance({ ...base, assumedDaytimeLoadShare: 1.5 })).rejects.toThrow(/out of range/);
    await cfo.setFinance(base);
    const got = await sales.getFinance();
    expect(got.set).toBe(true);
    expect(got.finance).toMatchObject({ years: 25, discountRatePct: 9, assumedDaytimeLoadShare: 0.6, approvedDiscountVnd: 0 });
  });
  it('new quotes use the CFO values', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const cfo = w.as('demo-cfo', 'cfo');
    await cfo.setFinance(base);
    const s = w.as('demo-sales-1', 'sales');
    const l = await s.createLead({ customer_name: 'Khách Tài Chính', phone: '0919 000 777' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
    await s.saveSurvey(surveyFor(l.id, 'demo-sales-1', w.clock.now()));
    const q = await s.issueQuote(l.id, 30);
    expect(q.snapshot.assumptions).toContain('Analysis period 25 years, discount rate 9%.');
  });
});
