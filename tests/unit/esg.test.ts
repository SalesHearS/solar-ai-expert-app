import { describe, expect, it } from 'vitest';
import { co2Avoided, DEFAULT_GRID_FACTOR, portfolioEsg, validGridFactor } from '../../src/domain/esg';

describe('ESG: avoided CO2', () => {
  it('uses the official 2024 Vietnam grid factor by default', () => {
    expect(DEFAULT_GRID_FACTOR.tCo2PerMWh).toBe(0.6187);
    expect(DEFAULT_GRID_FACTOR.source).toMatch(/11232\/BNNMT-BĐKH/);
  });
  it('counts on-site use only, degrading each year', () => {
    const c = co2Avoided(10_000, { tCo2PerMWh: 0.6187 }, 20, 0.5)!;
    expect(c.tPerYear).toBe(6.2);
    // 6.187 × Σ 0.995^y, y = 0..19
    const sum = Array.from({ length: 20 }, (_, y) => 6.187 * 0.995 ** y).reduce((a, b) => a + b, 0);
    expect(c.tOverYears).toBeCloseTo(Math.round(sum * 10) / 10, 5);
    expect(co2Avoided(0, { tCo2PerMWh: 0.6 }, 20, 0.5)).toBeNull();
  });
  it('sums the portfolio', () => {
    const p = portfolioEsg([{ dcKwp: 10, annualPvKwh: 14000, annualSelfKwh: 10000, won: true }, { dcKwp: 5.5, annualPvKwh: 7000, annualSelfKwh: 5000, won: false }], { tCo2PerMWh: 0.6187 });
    expect(p.quoted).toEqual({ projects: 2, kwp: 15.5, mwhPerYear: 21, tCo2PerYear: 9.3 });
    expect(p.won.projects).toBe(1);
  });
  it('validates an admin-set factor', () => {
    expect(validGridFactor({ tCo2PerMWh: 0.6, year: 2025, source: 'Công văn …' })).toBeNull();
    expect(validGridFactor({ tCo2PerMWh: 3, year: 2025, source: 'x source' })).toMatch(/between/);
    expect(validGridFactor({ tCo2PerMWh: 0.6, year: 2025, source: '' })).toMatch(/source/);
  });
});
