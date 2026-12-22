import { describe, expect, it } from 'vitest';
import { frameLevels, installEstimate, installFileSchema, validTiers, type InstallLine } from '../../src/domain/installPrices';

// Synthetic numbers only: the company's real prices live in its database, never in this public repo.
const file = {
  format: 'sae-install-prices-v1', source: 'test sheet',
  lines: [
    { id: 'flush-labor', group: 'flush', label_vi: 'Nhân công áp mái', basis: 'cost', vat: 'incl', vat_rate: 0.08, unit: 'vnd_per_kwp', min: 500, max: 700 },
    { id: 'flush-mat', group: 'flush', label_vi: 'Vật tư áp mái', basis: 'cost', vat: 'excl', unit: 'vnd_per_kwp', amount: 100 },
    { id: 'frame-a', group: 'frame', level: 'a', level_vi: 'Mức A', label_vi: 'Khung', basis: 'sell', vat: 'unstated', unit: 'vnd_per_kwp', amount: 2000 },
    { id: 'frame-b', group: 'frame', level: 'b', level_vi: 'Mức B', label_vi: 'Khung', basis: 'sell', vat: 'unstated', unit: 'vnd_per_kwp', amount: 800, ref_kwp: 40 },
    { id: 'frame-b-labor', group: 'frame', level: 'b', level_vi: 'Mức B', label_vi: 'Nhân công', basis: 'unstated', vat: 'unstated', unit: 'vnd_per_kwp', amount: 1000.5, ref_kwp: 40 },
    { id: 'safety', group: 'safety', label_vi: 'An toàn', basis: 'unstated', vat: 'unstated', unit: 'vnd_per_system', amount: 30000, ref_kwp: 40 },
  ],
};
const lines = installFileSchema.parse(file).lines as InstallLine[];

describe('installation price list', () => {
  it('keeps every line as given and rejects malformed files', () => {
    expect(lines.find((l) => l.id === 'frame-b-labor')!.amount).toBe(1000.5);
    expect(installFileSchema.safeParse({ ...file, lines: [{ ...file.lines[0], amount: 1 }] }).success).toBe(false);
    expect(installFileSchema.safeParse({ ...file, lines: [{ ...file.lines[5], ref_kwp: null }] }).success).toBe(false);
    expect(installFileSchema.safeParse({ ...file, lines: [file.lines[0], file.lines[0]] }).success).toBe(false);
  });
  it('lists frame offers', () => {
    expect(frameLevels(lines)).toEqual([{ level: 'a', label: 'Mức A' }, { level: 'b', label: 'Mức B' }]);
  });
  it('shows a range until the CFO sets size bands, never inventing one', () => {
    const r = installEstimate(lines, { mount: 'flush', frameLevel: null, safety: false }, 10);
    expect(r.map((x) => x.id)).toEqual(['flush-labor', 'flush-mat']);
    expect(r[0]).toMatchObject({ amountVnd: null, rangeVnd: [5000, 7000], note: { code: 'no_tiers' } });
    expect(r[1]).toMatchObject({ amountVnd: 1000, basis: 'cost', vat: 'excl' });
    const banded = lines.map((l) => (l.id === 'flush-labor' ? { ...l, tiers: [{ upToKwp: 20, vndPerKwp: 700 }, { upToKwp: null, vndPerKwp: 500 }] } : l));
    expect(installEstimate(banded, { mount: 'flush', frameLevel: null, safety: false }, 30)[0]).toMatchObject({ amountVnd: 15000, rangeVnd: null });
    // "below 20 kWp": a 20 kWp system already takes the next band
    expect(installEstimate(banded, { mount: 'flush', frameLevel: null, safety: false }, 20)[0]).toMatchObject({ amountVnd: 10000 });
    expect(installEstimate(banded, { mount: 'flush', frameLevel: null, safety: false }, 19.9)[0]).toMatchObject({ amountVnd: 13930 });
  });
  it('applies a per-system amount only at its reference size', () => {
    const at = installEstimate(lines, { mount: 'frame', frameLevel: 'b', safety: true }, 40);
    expect(at.map((x) => [x.id, x.amountVnd])).toEqual([['frame-b', 32000], ['frame-b-labor', 40020], ['safety', 30000]]);
    const other = installEstimate(lines, { mount: 'frame', frameLevel: 'b', safety: true }, 12);
    expect(other.find((x) => x.id === 'safety')).toMatchObject({ amountVnd: null, note: { code: 'no_scale', refKwp: 40 } });
    expect(other.find((x) => x.id === 'frame-b')).toMatchObject({ amountVnd: 9600, note: { code: 'ref_size' } });
  });
  it('checks CFO size bands', () => {
    const l = { min: 500, max: 700 };
    expect(validTiers([{ upToKwp: 20, vndPerKwp: 700 }, { upToKwp: null, vndPerKwp: 500 }], l)).toBeNull();
    expect(validTiers([{ upToKwp: 20, vndPerKwp: 900 }, { upToKwp: null, vndPerKwp: 500 }], l)).toMatch(/inside the range/);
    expect(validTiers([{ upToKwp: 20, vndPerKwp: 700 }], l)).toMatch(/last band/);
    expect(validTiers([{ upToKwp: 20, vndPerKwp: 700 }, { upToKwp: 10, vndPerKwp: 600 }, { upToKwp: null, vndPerKwp: 500 }], l)).toMatch(/increase/);
  });
  it('accepts size bands given in the file, per kWp', () => {
    const f = { ...file, lines: [{ id: 'safety-kwp', group: 'safety', label_vi: 'An toàn', basis: 'unstated', vat: 'unstated', unit: 'vnd_per_kwp', min: 800, max: 1200, tiers: [{ upToKwp: 10, vndPerKwp: 1200 }, { upToKwp: 40, vndPerKwp: 950 }, { upToKwp: null, vndPerKwp: 800 }] }] };
    const l = installFileSchema.parse(f).lines;
    const at = (kwp: number) => installEstimate(l, { mount: 'flush', frameLevel: null, safety: true }, kwp)[0]!.amountVnd;
    expect([at(5), at(10), at(39), at(40)]).toEqual([6000, 9500, 37050, 32000]);
    expect(installFileSchema.safeParse({ ...f, lines: [{ ...f.lines[0], tiers: [{ upToKwp: 10, vndPerKwp: 5000 }, { upToKwp: null, vndPerKwp: 800 }] }] }).success).toBe(false);
  });
});
