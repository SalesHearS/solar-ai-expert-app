/**
 * Battery dispatch simulation (self-consumption mode):
 * SOC_next = SOC + charge_kW*eta_charge*dt - discharge_kW/eta_discharge*dt
 * with SOC limits, power limits, backup reserve, calendar degradation and an energy-conservation check.
 */
import { issue, type EngineIssue } from './issues';
import type { BessSpec } from './equipment';

export interface BessOptions {
  initialSocPct: number;
  /** Backup reserve: the battery never discharges below max(minSoc, reserve) for self-consumption. */
  reservePct: number;
  /** Years of degradation already applied (0 = new). */
  ageYears: number;
  /** If true, out-of-range initial SOC is clamped (with an issue) instead of rejected. */
  clampInitialSoc?: boolean;
  /** Grid export cap in kW (0 = zero-export, null/undefined = no cap). Surplus above it is curtailed. */
  exportLimitKw?: number | null;
}

/** Treat `units` identical batteries as one bank (capacity and power scale, SOC limits and efficiencies do not). */
export function bankOf(spec: BessSpec, units: number): BessSpec {
  return { ...spec, usableKwh: spec.usableKwh * units, maxChargeKw: spec.maxChargeKw * units, maxDischargeKw: spec.maxDischargeKw * units };
}

export interface BessResult {
  ok: boolean;
  capacityKwh: number;
  socKwh: number[];
  chargeKwh: number[];
  dischargeKwh: number[];
  gridImport: number[];
  gridExport: number[];
  directSelf: number[];
  curtailed: number[];
  totals: { pvAc: number; load: number; directSelf: number; charge: number; discharge: number; gridImport: number; gridExport: number; curtailed: number; losses: number; deltaStored: number };
  issues: EngineIssue[];
}

const sum = (a: readonly number[]) => a.reduce((s, v) => s + v, 0);

export function simulateBess(pvAcKwh: readonly number[], loadKwh: readonly number[], intervalMinutes: number, spec: BessSpec, o: BessOptions): BessResult {
  const issues: EngineIssue[] = [];
  const fail = (): BessResult => ({ ok: false, capacityKwh: 0, socKwh: [], chargeKwh: [], dischargeKwh: [], gridImport: [], gridExport: [], directSelf: [], curtailed: [], totals: { pvAc: 0, load: 0, directSelf: 0, charge: 0, discharge: 0, gridImport: 0, gridExport: 0, curtailed: 0, losses: 0, deltaStored: 0 }, issues });
  if (!(spec.minSocPct >= 0 && spec.maxSocPct <= 100 && spec.minSocPct < spec.maxSocPct)) issues.push(issue('BESS_SOC_LIMITS_INVALID', 'error', 'BESS SOC limits must satisfy 0 ≤ min < max ≤ 100.'));
  if (!(spec.chargeEffPct > 0 && spec.chargeEffPct <= 100 && spec.dischargeEffPct > 0 && spec.dischargeEffPct <= 100)) issues.push(issue('BESS_EFFICIENCY_INVALID', 'error', 'BESS efficiencies must be in (0, 100] %.'));
  if (!(spec.usableKwh > 0 && spec.maxChargeKw > 0 && spec.maxDischargeKw > 0)) issues.push(issue('BESS_RATING_INVALID', 'error', 'BESS capacity and power ratings must be positive.'));
  if (!(o.reservePct >= 0 && o.reservePct <= 100)) issues.push(issue('BESS_RESERVE_INVALID', 'error', 'Backup reserve must be between 0 and 100 %.'));
  if (pvAcKwh.length !== loadKwh.length) issues.push(issue('SERIES_LENGTH_MISMATCH', 'error', 'PV and load series must have the same length.'));
  if (o.exportLimitKw !== undefined && o.exportLimitKw !== null && !(o.exportLimitKw >= 0)) issues.push(issue('EXPORT_LIMIT_INVALID', 'error', 'Export limit must be 0 (zero-export) or more.'));
  if ([...pvAcKwh, ...loadKwh].some((v) => !(v >= 0))) issues.push(issue('NEGATIVE_ENERGY', 'error', 'Energy values must be finite and 0 or more.'));
  if (issues.length) return fail();

  let soc0 = o.initialSocPct;
  if (soc0 < spec.minSocPct || soc0 > spec.maxSocPct || !Number.isFinite(soc0)) {
    if (!o.clampInitialSoc) {
      issues.push(issue('BESS_INITIAL_SOC_OUT_OF_BOUNDS', 'error', `Initial SOC ${soc0}% is outside the allowed range ${spec.minSocPct}–${spec.maxSocPct}%.`));
      return fail();
    }
    const clamped = Math.min(spec.maxSocPct, Math.max(spec.minSocPct, Number.isFinite(soc0) ? soc0 : spec.minSocPct));
    issues.push(issue('BESS_INITIAL_SOC_CLAMPED', 'warning', `Initial SOC ${soc0}% was clamped to ${clamped}% (allowed ${spec.minSocPct}–${spec.maxSocPct}%).`));
    soc0 = clamped;
  }
  const dt = intervalMinutes / 60;
  const cap = spec.usableKwh * (1 - spec.degradationPctPerYear / 100) ** o.ageYears;
  const etaC = spec.chargeEffPct / 100;
  const etaD = spec.dischargeEffPct / 100;
  const maxStore = (cap * spec.maxSocPct) / 100;
  const floor = (cap * Math.max(spec.minSocPct, o.reservePct)) / 100;
  let soc = (cap * soc0) / 100;
  const startSoc = soc;
  const socArr: number[] = [];
  const ch: number[] = [];
  const dis: number[] = [];
  const imp: number[] = [];
  const exp: number[] = [];
  const direct: number[] = [];
  const curt: number[] = [];
  const exportCap = o.exportLimitKw === undefined || o.exportLimitKw === null ? Infinity : o.exportLimitKw * dt;
  for (let i = 0; i < loadKwh.length; i++) {
    const pv = pvAcKwh[i]!;
    const load = loadKwh[i]!;
    const d = Math.min(pv, load);
    direct.push(d);
    const surplus = pv - d;
    const deficit = load - d;
    // charge_kW*dt is the AC energy drawn; stored energy is charge*eta_c
    const c = Math.max(0, Math.min(surplus, spec.maxChargeKw * dt, (maxStore - soc) / etaC));
    soc += c * etaC;
    // discharge_kW*dt is AC energy delivered; energy removed from storage is delivered/eta_d
    const x = Math.max(0, Math.min(deficit, spec.maxDischargeKw * dt, (soc - floor) * etaD));
    soc -= x / etaD;
    ch.push(c);
    dis.push(x);
    const left = surplus - c;
    const e = Math.min(left, exportCap);
    exp.push(e);
    curt.push(left - e);
    imp.push(deficit - x);
    socArr.push(soc);
  }
  const totals = {
    pvAc: sum(pvAcKwh), load: sum(loadKwh), directSelf: sum(direct), charge: sum(ch), discharge: sum(dis),
    gridImport: sum(imp), gridExport: sum(exp), curtailed: sum(curt),
    losses: sum(ch) * (1 - etaC) + sum(dis) * (1 / etaD - 1),
    deltaStored: soc - startSoc,
  };
  const tol = 1e-6 * Math.max(1, totals.pvAc, totals.load);
  const pvClosure = totals.pvAc - (totals.directSelf + totals.charge + totals.gridExport + totals.curtailed);
  const loadClosure = totals.load - (totals.directSelf + totals.discharge + totals.gridImport);
  const storeClosure = totals.charge - totals.discharge - totals.losses - totals.deltaStored;
  if (Math.abs(pvClosure) > tol || Math.abs(loadClosure) > tol || Math.abs(storeClosure) > tol) {
    issues.push(issue('ENERGY_CONSERVATION_FAILED', 'error', 'BESS energy balance does not close; result rejected.'));
  }
  const minObserved = Math.min(...socArr, startSoc);
  const maxObserved = Math.max(...socArr, startSoc);
  if (minObserved < Math.min(floor, startSoc) - tol || maxObserved > maxStore + tol) issues.push(issue('BESS_SOC_VIOLATION', 'error', 'Simulated SOC left its allowed bounds.'));
  return { ok: !issues.some((i) => i.severity === 'error'), capacityKwh: cap, socKwh: socArr, chargeKwh: ch, dischargeKwh: dis, gridImport: imp, gridExport: exp, directSelf: direct, curtailed: curt, totals, issues };
}

/** Number of battery units needed to carry a critical load for the backup duration from the reserve band. */
export function bessUnitsForBackup(spec: BessSpec, criticalLoadKw: number, backupHours: number, reservePct: number): number {
  if (!(criticalLoadKw > 0 && backupHours > 0)) return 0;
  const energyPerUnit = (spec.usableKwh * (reservePct - spec.minSocPct)) / 100 * (spec.dischargeEffPct / 100);
  const byEnergy = energyPerUnit > 0 ? Math.ceil((criticalLoadKw * backupHours) / energyPerUnit) : Infinity;
  const byPower = Math.ceil(criticalLoadKw / spec.maxDischargeKw);
  return Math.max(byEnergy, byPower);
}
