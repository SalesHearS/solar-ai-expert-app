import { cashflows, checkPricebook, computeCapex, irr, monthlyEnergyCharge, npv, payback, roundVnd, sensitivity, validateTariff, intervalEnergyCharge, type Tariff } from '../../src/engine';
import { DEMO_PRICEBOOK, DEMO_TARIFF_TIERED } from '../../src/fixtures/demo';

describe('finance', () => {
  it('rounds VND half away from zero per line', () => {
    expect(roundVnd(2.5)).toBe(3);
    expect(roundVnd(-2.5)).toBe(-3);
    const c = computeCapex({ lines: [{ sku: 'A', description: 'a', category: 'module', qty: 3, unit: 'pcs', unitSellVnd: 333_333.5, unitCostVnd: 300_000, vatRate: 0.08, laborVndPerUnit: 0, shippingVndPerUnit: 0 }], contingencyPct: 0, approvedDiscountVnd: 0 });
    expect(c.lines[0]!.amountVnd).toBe(1_000_001);
    expect(c.vatVnd).toBe(80_000);
    expect(c.totalVnd).toBe(1_080_001);
    expect(Number.isInteger(c.totalVnd)).toBe(true);
  });
  it('CAPEX = BOM + labour + shipping + tax + contingency − discount', () => {
    const c = computeCapex({ lines: [{ sku: 'A', description: 'a', category: 'module', qty: 10, unit: 'pcs', unitSellVnd: 1_000_000, unitCostVnd: 800_000, vatRate: 0.1, laborVndPerUnit: 100_000, shippingVndPerUnit: 50_000 }], contingencyPct: 5, approvedDiscountVnd: 200_000 });
    expect(c.equipmentVnd).toBe(10_000_000);
    expect(c.vatVnd).toBe(1_150_000);
    expect(c.contingencyVnd).toBe(575_000);
    expect(c.totalVnd).toBe(11_500_000 + 1_150_000 + 575_000 - 200_000);
    expect(c.marginVnd).toBe(c.totalVnd - c.vatVnd - (8_000_000 + 1_500_000));
  });
  it('rejects negative prices', () => {
    const c = computeCapex({ lines: [{ sku: 'A', description: 'a', category: 'x', qty: 1, unit: 'pcs', unitSellVnd: -1, unitCostVnd: 0, vatRate: 0, laborVndPerUnit: 0, shippingVndPerUnit: 0 }], contingencyPct: 0, approvedDiscountVnd: 0 });
    expect(c.issues.map((i) => i.code)).toContain('BOM_LINE_INVALID');
  });
  it('NPV and IRR agree with a hand-computed case', () => {
    const flows = [500, 500, 500];
    expect(npv(10, 1000, flows)).toBe(Math.round(500 / 1.1 + 500 / 1.21 + 500 / 1.331 - 1000));
    const r = irr(1000, flows);
    expect(r.irrPct).not.toBeNull();
    expect(npv(r.irrPct!, 1000, flows)).toBe(0);
    expect(r.irrPct!).toBeCloseTo(23.3752, 3);
  });
  it('IRR refuses non-unique or undefined roots', () => {
    expect(irr(1000, [100, 100]).irrPct === null || irr(1000, [100, 100]).irrPct! < 0).toBe(true);
    expect(irr(-10, [10, 10]).irrPct).toBeNull(); // no sign change
    expect(irr(100, [230, -132]).reason).toMatch(/more than once/); // two real roots: 10% and 20%
    // a negative replacement year does not prevent a unique IRR
    const withRepl = irr(1000, [300, 300, -100, 300, 300, 300]);
    expect(withRepl.irrPct).not.toBeNull();
    expect(Math.abs(npv(withRepl.irrPct!, 1000, [300, 300, -100, 300, 300, 300]))).toBeLessThanOrEqual(1);
  });
  it('simple and discounted payback', () => {
    expect(payback(1000, [400, 400, 400])).toBe(2.5);
    expect(payback(1000, [100, 100])).toBeNull();
    expect(payback(1000, [400, 400, 400, 400], 10)!).toBeGreaterThan(2.5);
  });
  it('cash flows apply escalation, degradation, OPEX and replacements', () => {
    const f = cashflows({ years: 3, year1SavingsVnd: 1000, priceEscalationPct: 10, pvDegradationPctPerYear: 0, opexYear1Vnd: 100, opexEscalationPct: 0, replacements: [{ year: 2, costVnd: 500, label: 'inv' }] });
    expect(f).toEqual([900, 1100 - 100 - 500, 1210 - 100]);
  });
  it('sensitivity covers ±10/±20% for yield, price and CAPEX', () => {
    const rows = sensitivity(1000, { years: 5, year1SavingsVnd: 300, priceEscalationPct: 0, pvDegradationPctPerYear: 0, opexYear1Vnd: 0, opexEscalationPct: 0, replacements: [] }, 8);
    expect(rows).toHaveLength(12);
    const capexUp = rows.find((r) => r.variable === 'capex' && r.changePct === 20)!;
    const capexDown = rows.find((r) => r.variable === 'capex' && r.changePct === -20)!;
    expect(capexUp.npvVnd).toBeLessThan(capexDown.npvVnd);
  });
});

describe('tariff', () => {
  it('computes tiered bills with VAT', () => {
    // 350 kWh: 100×2000 + 200×2600 + 50×3200 = 880,000 → ×1.08
    expect(monthlyEnergyCharge(DEMO_TARIFF_TIERED, 350)).toBe(950_400);
    expect(monthlyEnergyCharge(DEMO_TARIFF_TIERED, 0)).toBe(0);
  });
  it('rejects stale, future and negative-price tariffs', () => {
    const stale: Tariff = { ...DEMO_TARIFF_TIERED, effectiveTo: '2025-12-31' };
    expect(validateTariff(stale, '2026-12-21').map((i) => i.code)).toContain('TARIFF_EXPIRED');
    expect(validateTariff({ ...DEMO_TARIFF_TIERED, effectiveFrom: '2027-01-01' }, '2026-12-21').map((i) => i.code)).toContain('TARIFF_NOT_YET_EFFECTIVE');
    expect(validateTariff({ ...DEMO_TARIFF_TIERED, kind: 'flat', vndPerKwh: -5 } as Tariff, '2026-12-21').map((i) => i.code)).toContain('TARIFF_PRICE_INVALID');
  });
  it('a non-demo tariff without a reviewer is rejected', () => {
    expect(validateTariff({ ...DEMO_TARIFF_TIERED, demo: false, reviewedBy: null }, '2026-12-21').map((i) => i.code)).toContain('TARIFF_NOT_REVIEWED');
  });
  it('TOU coverage and pricing use Asia/Ho_Chi_Minh local hours', () => {
    const tou: Tariff = { ...DEMO_TARIFF_TIERED, kind: 'tou', bands: [{ name: 'peak', vndPerKwh: 3000, hours: [17, 18, 19], days: 'all' }, { name: 'off', vndPerKwh: 1000, hours: [...Array(24).keys()].filter((h) => ![17, 18, 19].includes(h)), days: 'all' }] };
    expect(validateTariff(tou, '2026-12-21').filter((i) => i.severity === 'error')).toEqual([]);
    // 10:00Z = 17:00 in Ho Chi Minh → peak
    expect(intervalEnergyCharge(tou, '2026-12-21T10:00:00Z', 60, [1])).toBe(Math.round(3000 * 1.08));
    expect(intervalEnergyCharge(tou, '2026-12-21T03:00:00Z', 60, [1])).toBe(Math.round(1000 * 1.08));
    const gap: Tariff = { ...tou, bands: [tou.bands[0]!] } as Tariff;
    expect(validateTariff(gap, '2026-12-21').map((i) => i.code)).toContain('TARIFF_TOU_COVERAGE');
  });
});

describe('pricebook gate', () => {
  const pb = { ...DEMO_PRICEBOOK, demo: false };
  it('blocks a missing pricebook', () => {
    expect(checkPricebook(null, '2026-12-21').map((i) => i.code)).toEqual(['PRICEBOOK_MISSING']);
  });
  it('blocks negative prices, expired, not-yet-valid, draft and missing SKUs', () => {
    expect(checkPricebook({ ...pb, items: [{ ...pb.items[0]!, unitSell: -1 }] }, '2026-12-21').map((i) => i.code)).toContain('PRICEBOOK_NEGATIVE_PRICE');
    expect(checkPricebook({ ...pb, validTo: '2026-12-20' }, '2026-12-21').map((i) => i.code)).toContain('PRICEBOOK_EXPIRED');
    expect(checkPricebook({ ...pb, validFrom: '2027-01-01' }, '2026-12-21').map((i) => i.code)).toContain('PRICEBOOK_NOT_YET_VALID');
    expect(checkPricebook({ ...pb, status: 'draft' }, '2026-12-21').map((i) => i.code)).toContain('PRICEBOOK_NOT_APPROVED');
    expect(checkPricebook(pb, '2026-12-21', ['NOPE']).map((i) => i.code)).toContain('PRICEBOOK_SKU_MISSING');
  });
  it('passes an approved, effective pricebook', () => {
    expect(checkPricebook(pb, '2026-12-21', ['DEMO-PV-550']).filter((i) => i.severity === 'error')).toEqual([]);
  });
});
