/**
 * Environmental figures for quotes and the portfolio (GRI 305 / IFRS S2 style: avoided Scope 2 emissions).
 *
 * Avoided CO2 = electricity the customer no longer buys from the grid (on-site use of PV) × Vietnam's grid emission
 * factor. Exported electricity is not counted (conservative), and the figure is an estimate, not a verified credit.
 */
export interface GridFactor { tCo2PerMWh: number; year: number; source: string }

/** Official grid emission factor for 2024: Công văn 11232/BNNMT-BĐKH, Ministry of Agriculture and Environment, 30/09/2026. */
export const DEFAULT_GRID_FACTOR: GridFactor = {
  tCo2PerMWh: 0.6187,
  year: 2024,
  source: 'Công văn 11232/BNNMT-BĐKH (30/09/2026), Bộ Nông nghiệp và Môi trường: hệ số phát thải lưới điện Việt Nam năm 2024',
};

export function validGridFactor(f: Partial<GridFactor>): string | null {
  if (!(typeof f.tCo2PerMWh === 'number' && f.tCo2PerMWh > 0 && f.tCo2PerMWh < 2)) return 'Emission factor must be between 0 and 2 tCO2/MWh.';
  if (!(Number.isInteger(f.year) && f.year! >= 2015 && f.year! <= 2100)) return 'Year of the factor is invalid.';
  if (!(typeof f.source === 'string' && f.source.trim().length >= 5)) return 'Name the official source of the factor.';
  return null;
}

export interface Co2Figures { tPerYear: number; tOverYears: number; years: number }

/**
 * Avoided CO2 for one option: year-1 on-site PV use, degrading each year, over the analysis period.
 * Rounded to 0.1 t. Returns null when there is no on-site use figure.
 */
export function co2Avoided(annualSelfKwh: number | null | undefined, f: Pick<GridFactor, 'tCo2PerMWh'>, years: number, degradationPctPerYear: number): Co2Figures | null {
  if (!(typeof annualSelfKwh === 'number' && annualSelfKwh > 0) || !(years >= 1)) return null;
  const year1 = (annualSelfKwh / 1000) * f.tCo2PerMWh;
  let total = 0;
  for (let y = 0; y < years; y++) total += year1 * (1 - degradationPctPerYear / 100) ** y;
  const r = (v: number) => Math.round(v * 10) / 10;
  return { tPerYear: r(year1), tOverYears: r(total), years };
}

/** Portfolio totals over quoted designs (latest version per lead, balanced option): kWp, kWh/yr, tCO2/yr. */
export function portfolioEsg(designs: Array<{ dcKwp: number; annualPvKwh: number; annualSelfKwh: number; won: boolean }>, f: Pick<GridFactor, 'tCo2PerMWh'>) {
  const sum = (xs: typeof designs) => ({
    projects: xs.length,
    kwp: Math.round(xs.reduce((a, d) => a + d.dcKwp, 0) * 10) / 10,
    mwhPerYear: Math.round(xs.reduce((a, d) => a + d.annualPvKwh, 0) / 100) / 10,
    tCo2PerYear: Math.round(xs.reduce((a, d) => a + (d.annualSelfKwh / 1000) * f.tCo2PerMWh, 0) * 10) / 10,
  });
  return { quoted: sum(designs), won: sum(designs.filter((d) => d.won)) };
}
