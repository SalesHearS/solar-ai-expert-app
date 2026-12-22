import { describe, expect, it } from 'vitest';
import { evnTariffs, EVN_FAMILIES } from '../../src/fixtures/evnTariffs';
import { validateTariff, monthlyEnergyCharge } from '../../src/engine/tariff';
import { effectiveTariff, type TariffDoc } from '../../src/domain/server';

const docs: TariffDoc[] = evnTariffs().map((x) => ({ tenant_id: 't', id: x.tariff.id, tariff: x.tariff, family: x.family, label_vi: x.label_vi, label_en: x.label_en, reviewed_at: null }));

describe('EVN tariffs from Decision 2892/QĐ-BCT', () => {
  it('has two VAT periods per customer group and every TOU tariff covers each hour once', () => {
    expect(docs).toHaveLength(EVN_FAMILIES.length * 2);
    for (const d of docs) {
      const issues = validateTariff(d.tariff, d.tariff.effectiveFrom).map((i) => i.code);
      expect(issues).toEqual(['TARIFF_NOT_REVIEWED']);
    }
  });
  it('loads unreviewed: a quote stays blocked until the CFO confirms', () => {
    expect(docs.every((d) => d.tariff.reviewedBy === null && !d.tariff.demo)).toBe(true);
  });
  it('residential tiers bill 150 kWh as 100 × 1,901 + 50 × 2,289 plus 8% VAT', () => {
    const sh = docs.find((d) => d.id === 'EVN-SH-2892-vat8')!;
    expect(monthlyEnergyCharge(sh.tariff, 150)).toBe(Math.round((100 * 1901 + 50 * 2289) * 1.08));
  });
  it('peak is 18:00–22:59 Monday to Saturday only, off-peak 00:00–05:59 daily', () => {
    const kd = docs.find((d) => d.id === 'EVN-KD-HA-2892-vat8')!.tariff;
    if (kd.kind !== 'tou') throw new Error('expected TOU');
    const price = (days: 'mon-sat' | 'sun', h: number) => kd.bands.find((b) => (b.days === 'all' || b.days === days) && b.hours.includes(h))!.vndPerKwh;
    expect(price('mon-sat', 12)).toBe(3089);
    expect(price('mon-sat', 19)).toBe(5313);
    expect(price('sun', 19)).toBe(3089);
    expect(price('sun', 3)).toBe(1880);
  });
  it('a quote dated after 31/12/2026 uses the 10% VAT version of the same group', () => {
    const sel = docs.find((d) => d.id === 'EVN-KD-HA-2892-vat8')!;
    expect(effectiveTariff(sel, docs, '2026-12-27').id).toBe('EVN-KD-HA-2892-vat8');
    expect(effectiveTariff(sel, docs, '2027-01-02').id).toBe('EVN-KD-HA-2892-vat10');
  });
});
