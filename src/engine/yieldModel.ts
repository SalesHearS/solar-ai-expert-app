/**
 * PV yield inputs. Yield must come from PVGIS (cached, versioned) or a manually entered, sourced
 * figure. When neither exists the yield is BLOCKED_REAL_DATA; DEMO fixtures are labelled.
 */
import type { VerificationState } from './issues';

export interface YieldSource {
  kind: 'pvgis' | 'nasa_power' | 'manual' | 'demo_fixture';
  /** kWh per kWp for each calendar month (12 values), already including system losses. */
  monthlyKwhPerKwp: number[];
  lossesPct: number;
  datasetVersion: string | null;
  fetchedAt: string | null;
  cacheKey: string | null;
  inputs: { lat: number; lon: number; tiltDeg: number; azimuthDeg: number };
  note: string;
  state: VerificationState;
}

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function annualSpecificYield(y: YieldSource): number {
  return y.monthlyKwhPerKwp.reduce((a, v) => a + v, 0);
}

/** Monthly AC-side production estimate (kWh) for a plane: kWp × specific yield × (1 − shading). */
export function monthlyProduction(kwp: number, y: YieldSource, shadingLoss: number): number[] {
  return y.monthlyKwhPerKwp.map((v) => kwp * v * (1 - shadingLoss));
}

/**
 * Synthetic hourly PV profile for one non-leap year (8760 values) that matches the monthly totals,
 * using a half-sine daylight shape from 06:00 to 18:00 local time. This is a DEMO/scenario tool for
 * illustrating dispatch; it is NOT a substitute for PVGIS hourly data and is always UNVERIFIED.
 */
export function syntheticHourlyProfile(monthlyKwh: readonly number[]): { values: number[]; state: 'UNVERIFIED' } {
  const shape: number[] = [];
  for (let h = 0; h < 24; h++) shape.push(h >= 6 && h < 18 ? Math.sin((Math.PI * (h - 6 + 0.5)) / 12) : 0);
  const shapeSum = shape.reduce((a, v) => a + v, 0);
  const values: number[] = [];
  monthlyKwh.forEach((kwh, m) => {
    const perDay = kwh / DAYS[m]!;
    for (let d = 0; d < DAYS[m]!; d++) for (let h = 0; h < 24; h++) values.push((perDay * shape[h]!) / shapeSum);
  });
  return { values, state: 'UNVERIFIED' };
}

export const DAYS_IN_MONTH = DAYS;

/** Spread monthly load totals into a flat-by-hour profile (used only when no interval data exists, for scenario BESS). */
export function flatHourlyFromMonthly(monthlyKwh: readonly number[], dayShape?: readonly number[]): number[] {
  const shape = dayShape ?? Array.from({ length: 24 }, () => 1);
  const shapeSum = shape.reduce((a, v) => a + v, 0);
  const out: number[] = [];
  monthlyKwh.forEach((kwh, m) => {
    const perDay = kwh / DAYS[m]!;
    for (let d = 0; d < DAYS[m]!; d++) for (let h = 0; h < 24; h++) out.push((perDay * shape[h]!) / shapeSum);
  });
  return out;
}
