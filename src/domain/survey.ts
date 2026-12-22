/** Survey model and conversion to the deterministic engine input. */
import type { Goals, EngineInput, FinanceAssumptions, LoadData } from '../engine/candidates';
import type { RoofPlaneInput } from '../engine/roof';
import type { YieldSource } from '../engine/yieldModel';
import { DAYS_IN_MONTH } from '../engine/yieldModel';
import { parseLocalDate } from '../engine/time';
import { issue, type EngineIssue } from '../engine/issues';
import type { InstallChoice } from './installPrices';

export interface BillEntry {
  id: string;
  periodStart: string;
  periodEnd: string;
  kwh: number;
  totalVnd: number;
  tariffId: string;
  source: 'manual' | 'csv' | 'ocr';
  /** OCR extractions are never used until a human confirms them. */
  ocrConfidence: number | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  /** Set when the figure is an estimate (quick entry), e.g. kWh worked out from the monthly bill amount. */
  estimate?: string | null;
}

export interface SiteInfo { address: string; mapsUrl: string; lat: number | null; lon: number | null; gpsAccuracyM: number | null; gpsCapturedAt: string | null; buildingType: string; phase: 1 | 3 | null;
  /** Export cap at the connection point (kW): 0 = zero-export, null = no cap known/applied. Optional for older surveys. */
  exportLimitKw?: number | null }

export interface Survey {
  id: string;
  tenant_id: string;
  lead_id: string;
  owner_uid: string;
  assignee_uids: string[];
  status: 'draft' | 'complete';
  step: number;
  site: SiteInfo;
  roofPlanes: RoofPlaneInput[];
  bills: BillEntry[];
  tariffId: string;
  interval: { startIso: string; intervalMinutes: number; hourly: number[]; source: string } | null;
  goals: Goals & { notes: string };
  yields: Record<string, YieldSource>;
  photos: string[];
  /** How the panels are mounted (installation price list options). Optional for older surveys. */
  install?: InstallChoice | null;
  updated_at: string;
}

export function emptySurvey(id: string, tenantId: string, leadId: string, ownerUid: string, now: string): Survey {
  return {
    id, tenant_id: tenantId, lead_id: leadId, owner_uid: ownerUid, assignee_uids: [], status: 'draft', step: 1,
    site: { address: '', mapsUrl: '', lat: null, lon: null, gpsAccuracyM: null, gpsCapturedAt: null, buildingType: 'house', phase: null },
    roofPlanes: [], bills: [], tariffId: '', interval: null,
    goals: { budgetVnd: null, priority: 'savings', criticalLoadKw: null, backupHours: null, wantsExpansion: false, notes: '' },
    yields: {}, photos: [], updated_at: now,
  };
}

/** Extract lat/lon from common Google Maps URL forms (…/@lat,lon,zoom · ?q=lat,lon · ?ll=lat,lon · !3dlat!4dlon). */
export function parseMapsUrl(url: string): { lat: number; lon: number } | null {
  const pats = [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/, /[?&](?:q|ll|query|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i];
  for (const p of pats) {
    const m = p.exec(url);
    if (m) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { lat, lon };
    }
  }
  return null;
}

export function validateSite(s: SiteInfo): EngineIssue[] {
  const out: EngineIssue[] = [];
  if (s.lat === null || s.lon === null) out.push(issue('SITE_NO_COORDS', 'error', 'Site latitude/longitude are required (GPS or Maps link).', 'lat'));
  else {
    if (!(s.lat >= -90 && s.lat <= 90)) out.push(issue('LAT_RANGE', 'error', 'Latitude must be between -90 and 90.', 'lat'));
    if (!(s.lon >= -180 && s.lon <= 180)) out.push(issue('LON_RANGE', 'error', 'Longitude must be between -180 and 180.', 'lon'));
  }
  if (!s.address.trim()) out.push(issue('SITE_NO_ADDRESS', 'warning', 'Site address is empty.', 'address'));
  return out;
}

export function validateBill(b: BillEntry): EngineIssue[] {
  const out: EngineIssue[] = [];
  try { parseLocalDate(b.periodStart); parseLocalDate(b.periodEnd); } catch { out.push(issue('BILL_DATES', 'error', 'Bill period dates must be valid YYYY-MM-DD.')); return out; }
  if (b.periodEnd < b.periodStart) out.push(issue('BILL_PERIOD_ORDER', 'error', 'Bill period end is before its start.'));
  if (!(b.kwh >= 0)) out.push(issue('BILL_KWH', 'error', 'Bill kWh must be 0 or more.'));
  if (!(b.totalVnd >= 0)) out.push(issue('BILL_AMOUNT', 'error', 'Bill amount must be 0 or more.'));
  if (b.source === 'ocr' && !b.confirmedBy) out.push(issue('BILL_OCR_UNCONFIRMED', 'error', 'OCR-extracted bill values need human confirmation before use.'));
  return out;
}

const dayMs = 86400000;
const toUtc = (d: string) => { const p = parseLocalDate(d); return Date.UTC(p.year, p.month - 1, p.day); };

/**
 * Monthly load from bills: each bill's kWh is spread over its days (inclusive) and added to the calendar months it
 * covers. Months with no bill coverage are filled with the average daily consumption of the covered days
 * (an explicit, labelled assumption). Unconfirmed OCR bills are excluded.
 */
export function monthlyLoadFromBills(bills: readonly BillEntry[]): { load: LoadData; filledMonths: number[]; assumption: string | null; issues: EngineIssue[] } {
  const issues: EngineIssue[] = [];
  const usable = bills.filter((b) => validateBill(b).every((i) => i.severity !== 'error'));
  if (usable.length < bills.length) issues.push(issue('BILLS_EXCLUDED', 'warning', `${bills.length - usable.length} bill(s) excluded (invalid or unconfirmed OCR).`));
  const kwh = Array.from({ length: 12 }, () => 0);
  const days = Array.from({ length: 12 }, () => 0);
  for (const b of usable) {
    const start = toUtc(b.periodStart);
    const end = toUtc(b.periodEnd);
    const n = Math.round((end - start) / dayMs) + 1;
    for (let t = start; t <= end; t += dayMs) {
      const m = new Date(t).getUTCMonth();
      kwh[m] = kwh[m]! + b.kwh / n;
      days[m] = days[m]! + 1;
    }
  }
  const coveredDays = days.reduce((a, v) => a + v, 0);
  const avgDaily = coveredDays > 0 ? kwh.reduce((a, v) => a + v, 0) / coveredDays : 0;
  const filled: number[] = [];
  const monthly = kwh.map((v, m) => {
    const full = DAYS_IN_MONTH[m]!;
    const covered = Math.min(days[m]!, full);
    if (covered >= full) return v;
    if (covered === 0) filled.push(m + 1);
    return v + (full - covered) * avgDaily;
  });
  return {
    load: { monthlyKwh: monthly.map((v) => Math.round(v * 100) / 100), billsCount: usable.length, hourlyKwh: null },
    filledMonths: filled,
    assumption: filled.length ? `Months ${filled.join(', ')} have no bill; estimated at the average daily consumption of billed days (${avgDaily.toFixed(2)} kWh/day).` : null,
    issues,
  };
}

export interface BuildInputParams {
  survey: Survey;
  asOfDate: string;
  catalog: Pick<EngineInput, 'modules' | 'inverters' | 'bess' | 'mountingSkuPerModule' | 'bosSkuPerKwp'>;
  pricebook: EngineInput['pricebook'];
  tariff: EngineInput['tariff'];
  finance: FinanceAssumptions;
  temps: EngineInput['temps'];
  hourlyPvPerKwp: number[] | null;
}

export function buildEngineInput(p: BuildInputParams): { input: EngineInput; assumptions: string[]; issues: EngineIssue[] } {
  const { load, assumption, issues } = monthlyLoadFromBills(p.survey.bills);
  const hourly = p.survey.interval && p.survey.interval.hourly.length === 8760 ? p.survey.interval.hourly : null;
  if (p.survey.interval && !hourly) issues.push(issue('INTERVAL_NOT_FULL_YEAR', 'warning', 'Interval data does not cover a full 8760-hour year; it is stored but not used for verified self-consumption.'));
  const assumptions = [
    `Analysis period ${p.finance.years} years, discount rate ${p.finance.discountRatePct}%.`,
    `Electricity price escalation scenario: ${p.finance.priceEscalationPct}% per year (scenario, not a forecast).`,
    `PV degradation ${p.finance.pvDegradationPctPerYear}% per year; O&M ${p.finance.opexPctOfCapexPerYear}% of CAPEX per year escalating ${p.finance.opexEscalationPct}%.`,
    p.finance.inverterReplacementYear ? `Inverter replaced in year ${p.finance.inverterReplacementYear} at today's price.` : 'No inverter replacement modelled.',
    'No revenue from exported electricity is included.',
    p.survey.site.exportLimitKw === 0 ? 'Zero-export connection: PV surplus is curtailed by the inverter.' : p.survey.site.exportLimitKw ? `Grid export capped at ${p.survey.site.exportLimitKw} kW; surplus above the cap is curtailed.` : 'No export cap applied (export earns nothing either way).',
    p.finance.bessReplacementYear ? `If a battery is proposed, it is replaced in year ${p.finance.bessReplacementYear} at today's price; battery savings fade with its degradation.` : 'No battery replacement modelled.',
    hourly ? 'Self-consumption computed hour by hour from the supplied interval load data.' : `Self-consumption is a scenario: ${Math.round(p.finance.assumedDaytimeLoadShare * 100)}% of monthly load assumed to occur during PV production hours (UNVERIFIED).`,
    `Preliminary string check temperatures: ${p.temps.minCellTempC} °C (cold Voc) and ${p.temps.maxCellTempC} °C (hot Vmp).`,
    `Contingency ${p.finance.contingencyPct}% of pre-tax cost.`,
  ];
  if (assumption) assumptions.push(assumption);
  if (p.survey.roofPlanes.some((r) => p.survey.yields[r.id]?.kind === 'nasa_power')) assumptions.push('Solar yield is a model estimate from NASA POWER long-term climate data at the site (not a site measurement); the engineer checks it before a contract is signed.');
  const est = p.survey.bills.find((b) => b.estimate)?.estimate;
  if (est) assumptions.push(`Consumption entered quickly, not from each bill: ${est} Check against the customer's bills before signing.`);
  const inst = p.survey.install;
  if (inst) assumptions.push(`Mounting: ${inst.mount === 'frame' ? 'galvanised steel frame' : 'flush on the existing roof'}${inst.safety ? ', with the raised-frame / high-wind safety option' : ''}. Installation is priced from the company's installation price list once the CFO confirms it.`);
  return {
    input: {
      asOfDate: p.asOfDate, planes: p.survey.roofPlanes,
      planeYields: p.survey.roofPlanes.filter((r) => p.survey.yields[r.id]).map((r) => ({ planeId: r.id, yieldSource: p.survey.yields[r.id]! })),
      hourlyPvPerKwp: hourly ? p.hourlyPvPerKwp : null,
      ...p.catalog, pricebook: p.pricebook, tariff: p.tariff,
      load: { ...load, hourlyKwh: hourly },
      goals: { budgetVnd: p.survey.goals.budgetVnd, priority: p.survey.goals.priority, criticalLoadKw: p.survey.goals.criticalLoadKw, backupHours: p.survey.goals.backupHours, wantsExpansion: p.survey.goals.wantsExpansion },
      finance: p.finance, temps: p.temps, exportLimitKw: p.survey.site.exportLimitKw ?? null, packing: { moduleGapM: 0.02, rowGapM: 0.3 },
    },
    assumptions,
    issues,
  };
}
