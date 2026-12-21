/**
 * Energy balance without storage.
 * With interval data: self_t = min(PV_t, load_t), import_t = max(load_t - PV_t, 0), export_t = max(PV_t - load_t, 0),
 * after inverter efficiency and AC clipping. Monthly totals alone cannot verify self-consumption, so the monthly path
 * returns an explicitly labelled UNVERIFIED scenario.
 */
import { issue, type EngineIssue, type VerificationState } from './issues';

/**
 * exportLimitKw: grid export cap at the point of connection (0 = zero-export, null/undefined = no cap).
 * Surplus above the cap is curtailed (the inverter throttles), never stored or sold.
 */
export interface InverterLimits { acKw: number; efficiencyPct: number; exportLimitKw?: number | null }

export interface IntervalBalance {
  intervalMinutes: number;
  pvAc: number[];
  self: number[];
  gridImport: number[];
  gridExport: number[];
  totals: { pvDc: number; clipped: number; conversionLoss: number; curtailed: number; pvAc: number; load: number; self: number; gridImport: number; gridExport: number };
  selfConsumptionRatio: number | null;
  selfSufficiencyRatio: number | null;
  state: VerificationState;
  issues: EngineIssue[];
}

const sum = (a: readonly number[]) => a.reduce((s, v) => s + v, 0);

export function intervalBalance(pvDcKwh: readonly number[], loadKwh: readonly number[], intervalMinutes: number, inv: InverterLimits, pvState: VerificationState = 'VERIFIED'): IntervalBalance {
  const issues: EngineIssue[] = [];
  if (pvDcKwh.length !== loadKwh.length) issues.push(issue('SERIES_LENGTH_MISMATCH', 'error', `PV series (${pvDcKwh.length}) and load series (${loadKwh.length}) must have the same length.`));
  if (![5, 10, 15, 30, 60].includes(intervalMinutes)) issues.push(issue('INTERVAL_UNSUPPORTED', 'error', 'Interval must be 5, 10, 15, 30 or 60 minutes.'));
  if (pvDcKwh.some((v) => !(v >= 0)) || loadKwh.some((v) => !(v >= 0))) issues.push(issue('NEGATIVE_ENERGY', 'error', 'Energy values must be finite and 0 or more.'));
  if (!(inv.acKw > 0) || !(inv.efficiencyPct > 0 && inv.efficiencyPct <= 100)) issues.push(issue('INVERTER_LIMITS_INVALID', 'error', 'Inverter AC power and efficiency must be positive.'));
  if (inv.exportLimitKw !== undefined && inv.exportLimitKw !== null && !(inv.exportLimitKw >= 0)) issues.push(issue('EXPORT_LIMIT_INVALID', 'error', 'Export limit must be 0 (zero-export) or more.'));
  if (issues.some((i) => i.severity === 'error')) {
    return { intervalMinutes, pvAc: [], self: [], gridImport: [], gridExport: [], totals: { pvDc: 0, clipped: 0, conversionLoss: 0, curtailed: 0, pvAc: 0, load: 0, self: 0, gridImport: 0, gridExport: 0 }, selfConsumptionRatio: null, selfSufficiencyRatio: null, state: 'UNVERIFIED', issues };
  }
  const dtH = intervalMinutes / 60;
  const capKwh = inv.acKw * dtH;
  const eff = inv.efficiencyPct / 100;
  const pvAc: number[] = [];
  const self: number[] = [];
  const imp: number[] = [];
  const exp: number[] = [];
  let clipped = 0;
  let conv = 0;
  let curtailed = 0;
  const exportCap = inv.exportLimitKw === undefined || inv.exportLimitKw === null ? Infinity : inv.exportLimitKw * dtH;
  for (let i = 0; i < loadKwh.length; i++) {
    const dc = pvDcKwh[i]!;
    const acUnclipped = dc * eff;
    const ac = Math.min(acUnclipped, capKwh);
    conv += dc - acUnclipped;
    clipped += acUnclipped - ac;
    const load = loadKwh[i]!;
    const surplus = Math.max(ac - load, 0);
    const exported = Math.min(surplus, exportCap);
    curtailed += surplus - exported;
    const delivered = ac - (surplus - exported);
    pvAc.push(delivered);
    self.push(Math.min(delivered, load));
    imp.push(Math.max(load - delivered, 0));
    exp.push(exported);
  }
  const totals = { pvDc: sum(pvDcKwh), clipped, conversionLoss: conv, curtailed, pvAc: sum(pvAc), load: sum(loadKwh), self: sum(self), gridImport: sum(imp), gridExport: sum(exp) };
  const tol = 1e-6 * Math.max(1, totals.pvDc, totals.load);
  if (Math.abs(totals.pvAc - totals.self - totals.gridExport) > tol || Math.abs(totals.load - totals.self - totals.gridImport) > tol || Math.abs(totals.pvDc - totals.pvAc - clipped - conv - curtailed) > tol) {
    issues.push(issue('ENERGY_CONSERVATION_FAILED', 'error', 'Energy balance does not close; result rejected.'));
  }
  return {
    intervalMinutes, pvAc, self, gridImport: imp, gridExport: exp, totals,
    selfConsumptionRatio: totals.pvAc > 0 ? totals.self / totals.pvAc : null,
    selfSufficiencyRatio: totals.load > 0 ? totals.self / totals.load : null,
    state: pvState === 'VERIFIED' ? 'VERIFIED' : pvState,
    issues,
  };
}

export interface MonthlyScenario {
  monthlyPvKwh: number[];
  monthlyLoadKwh: number[];
  monthlySelfKwh: number[];
  monthlyExportKwh: number[];
  assumedDaytimeLoadShare: number;
  selfConsumptionRatio: number | null;
  state: 'UNVERIFIED';
  issues: EngineIssue[];
}

/**
 * Scenario-only estimate when only monthly bills exist: assumes a stated share of the monthly load occurs while the
 * PV produces. The share is a sales assumption and MUST be shown as such; the result is always UNVERIFIED.
 */
export function monthlyScenario(monthlyPvKwh: readonly number[], monthlyLoadKwh: readonly number[], assumedDaytimeLoadShare: number): MonthlyScenario {
  const issues: EngineIssue[] = [issue('SELF_USE_UNVERIFIED', 'warning', 'No interval load data: self-consumption is a scenario based on an assumed daytime load share and is not verified.')];
  if (monthlyPvKwh.length !== 12 || monthlyLoadKwh.length !== 12) issues.push(issue('MONTHLY_SERIES_LENGTH', 'error', 'Monthly scenario needs 12 PV and 12 load values.'));
  if (!(assumedDaytimeLoadShare >= 0 && assumedDaytimeLoadShare <= 1)) issues.push(issue('DAYTIME_SHARE_RANGE', 'error', 'Assumed daytime load share must be between 0 and 1.'));
  if ([...monthlyPvKwh, ...monthlyLoadKwh].some((v) => !(v >= 0))) issues.push(issue('NEGATIVE_ENERGY', 'error', 'Energy values must be 0 or more.'));
  const selfK = monthlyPvKwh.map((pv, i) => Math.min(pv, (monthlyLoadKwh[i] ?? 0) * assumedDaytimeLoadShare));
  const expK = monthlyPvKwh.map((pv, i) => pv - selfK[i]!);
  const pvTotal = sum(monthlyPvKwh);
  return { monthlyPvKwh: [...monthlyPvKwh], monthlyLoadKwh: [...monthlyLoadKwh], monthlySelfKwh: selfK, monthlyExportKwh: expK, assumedDaytimeLoadShare, selfConsumptionRatio: pvTotal > 0 ? sum(selfK) / pvTotal : null, state: 'UNVERIFIED', issues };
}
