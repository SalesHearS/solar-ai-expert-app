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

describe('EVN schedule sections 5–9 (QĐ 2892/QĐ-BCT)', () => {
  it('covers every item of the schedule, wholesale items flagged', () => {
    const items = EVN_FAMILIES.map((f) => f.item);
    for (const i of ['1.1.1','1.1.2','1.2','1.3','2.1.1','2.1.2','2.2.1','2.2.2','3.1.1','3.1.2','3.2.1','3.2.2','3.3.1','3.3.2','4','5.1','5.2','6.1.1.1','6.1.1.2','6.1.2','6.2.1.1','6.2.1.2','6.2.2','7.1','7.2','8.1.1','8.1.2','8.1.3','8.2.1','8.2.2','9']) expect(items).toContain(i);
    for (const f of EVN_FAMILIES) expect(!!f.wholesale).toBe(Number(f.item!.split('.')[0]) >= 5);
  });
  it('keeps the decision\'s prices', () => {
    const get = (fam: string) => EVN_FAMILIES.find((f) => f.family === fam)!.tariff;
    expect(get('EVN-BL-NT-SH')).toMatchObject({ kind: 'tiered', blocks: [{ vndPerKwh: 1582 }, { vndPerKwh: 1795 }, { vndPerKwh: 2236 }, { vndPerKwh: 2754 }, { vndPerKwh: 3142 }] });
    expect(get('EVN-BL-TH-KHAC')).toEqual({ kind: 'tou', normal: 2929, offPeak: 1782, peak: 5037 });
    expect(get('EVN-BL-KCN-110-100')).toEqual({ kind: 'tou', normal: 1726, offPeak: 1095, peak: 3150 });
    expect(get('EVN-BL-CHO')).toEqual({ kind: 'flat', vndPerKwh: 2762 });
    expect(evnTariffs().filter((x) => x.wholesale)).toHaveLength(16 * 2);
    expect(evnTariffs().every((x) => x.tariff.reviewedBy === null)).toBe(true);
  });
});
