import { amountFromKwh, kwhFromAmount, last12Months, quickBills } from '../../src/domain/quickBills';
import { monthlyEnergyCharge, type Tariff } from '../../src/engine/tariff';
import { evnTariffs } from '../../src/fixtures/evnTariffs';
import { monthlyLoadFromBills } from '../../src/domain/survey';

const res = evnTariffs().find((x) => x.tariff.id.startsWith('EVN-SH-') && x.tariff.id.endsWith('vat8'))!.tariff as Tariff;
const tou = evnTariffs().find((x) => x.tariff.kind === 'tou')!.tariff as Tariff;

describe('quick consumption entry', () => {
  it('last 12 full months before today, oldest first', () => {
    const m = last12Months('2026-12-22');
    expect(m[0]).toEqual({ start: '2025-12-01', end: '2025-12-31', label: '12/2025' });
    expect(m[11]).toEqual({ start: '2026-11-01', end: '2026-11-30', label: '11/2026' });
    expect(m.find((x) => x.label === '02/2026')!.end).toBe('2026-02-28');
  });
  it('tiered tariff: amount → kWh is the exact inverse of the bill', () => {
    for (const kwh of [50, 180, 350, 650, 1200]) expect(kwhFromAmount(res, monthlyEnergyCharge(res, kwh))).toBe(kwh);
    expect(amountFromKwh(res, 300)).toBe(monthlyEnergyCharge(res, 300));
  });
  it('TOU tariff: uses the weekly average price, round-trips', () => {
    const vnd = amountFromKwh(tou, 1000);
    expect(vnd).toBeGreaterThan(0);
    expect(Math.abs(kwhFromAmount(tou, vnd) - 1000)).toBeLessThanOrEqual(1);
  });
  it('one value per month becomes 12 valid bills marked as estimates; blanks are skipped', () => {
    let n = 0;
    const bills = quickBills({ today: '2026-12-22', unit: 'vnd', values: [2_000_000, ...Array(10).fill(2_000_000), null], tariff: res, tariffId: 'EVN-SH', uid: 'u1', now: '2026-12-22T00:00:00Z', newId: () => `b${n++}` });
    expect(bills).toHaveLength(11);
    expect(bills.every((b) => b.estimate && b.kwh > 0 && b.totalVnd === 2_000_000 && b.confirmedBy === 'u1')).toBe(true);
    const load = monthlyLoadFromBills(bills);
    expect(load.load.billsCount).toBe(11);
    expect(load.filledMonths).toEqual([11]);
  });
});
