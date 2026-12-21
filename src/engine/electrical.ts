/**
 * Preliminary string sizing checks (cold Voc, hot Vmp, MPPT window, MPPT current, DC/AC ratio).
 * This is a screening check for sales; final string design needs engineer sign-off.
 */
import { issue, type EngineIssue } from './issues';
import type { InverterSpec, ModuleSpec } from './equipment';

export interface SiteTemperatures {
  /** Record minimum ambient/cell temperature for cold Voc (°C). */
  minCellTempC: number;
  /** Expected maximum cell temperature for hot Vmp (°C). */
  maxCellTempC: number;
}

export interface StringDesign {
  modulesPerString: number;
  strings: number;
  inverterCount: number;
}

export interface StringCheck {
  coldVocV: number;
  hotVmpV: number;
  minModulesPerString: number;
  maxModulesPerString: number;
  dcAcRatio: number;
  issues: EngineIssue[];
}

export function coldVoc(m: ModuleSpec, t: SiteTemperatures): number {
  return m.vocV * (1 + (m.tempCoeffVocPctPerC / 100) * (t.minCellTempC - 25));
}

export function hotVmp(m: ModuleSpec, t: SiteTemperatures): number {
  const coeff = m.tempCoeffVmpPctPerC ?? m.tempCoeffVocPctPerC;
  return m.vmpV * (1 + (coeff / 100) * (t.maxCellTempC - 25));
}

/** Allowed modules per string range for this module/inverter/site. */
export function stringLimits(m: ModuleSpec, inv: InverterSpec, t: SiteTemperatures): { min: number; max: number } {
  const vMax = Math.min(inv.maxDcVoltageV, m.maxSystemVoltageV, inv.mpptVmaxV * 1.0);
  const max = Math.floor(vMax / coldVoc(m, t));
  const min = Math.ceil(inv.mpptVminV / hotVmp(m, t));
  return { min, max };
}

export function checkStringDesign(m: ModuleSpec, inv: InverterSpec, d: StringDesign, t: SiteTemperatures): StringCheck {
  const issues: EngineIssue[] = [];
  const cv = coldVoc(m, t);
  const hv = hotVmp(m, t);
  const { min, max } = stringLimits(m, inv, t);
  const stringCold = cv * d.modulesPerString;
  const stringHot = hv * d.modulesPerString;
  if (m.tempCoeffVmpPctPerC === undefined) {
    issues.push(issue('VMP_COEFF_PROXY', 'info', 'Datasheet Vmp temperature coefficient not provided; Voc coefficient used as a proxy.'));
  }
  if (stringCold > Math.min(inv.maxDcVoltageV, m.maxSystemVoltageV)) {
    issues.push(issue('COLD_VOC_EXCEEDS_MAX', 'error', `Cold-weather string Voc ${stringCold.toFixed(1)} V exceeds the maximum DC voltage ${Math.min(inv.maxDcVoltageV, m.maxSystemVoltageV)} V.`));
  }
  if (stringCold > inv.mpptVmaxV) {
    issues.push(issue('COLD_VOC_ABOVE_MPPT', 'warning', `Cold-weather string Voc ${stringCold.toFixed(1)} V is above the MPPT window maximum ${inv.mpptVmaxV} V.`));
  }
  if (stringHot < inv.mpptVminV) {
    issues.push(issue('HOT_VMP_BELOW_MPPT', 'error', `Hot-weather string Vmp ${stringHot.toFixed(1)} V is below the MPPT window minimum ${inv.mpptVminV} V.`));
  }
  const totalMppts = inv.mpptCount * d.inverterCount;
  const stringsPerMppt = Math.ceil(d.strings / totalMppts);
  if (stringsPerMppt > inv.maxStringsPerMppt) {
    issues.push(issue('MPPT_STRING_COUNT', 'error', `${stringsPerMppt} strings per MPPT exceeds the inverter limit of ${inv.maxStringsPerMppt}.`));
  }
  if (stringsPerMppt * m.impA > inv.maxInputCurrentPerMpptA) {
    issues.push(issue('MPPT_CURRENT_EXCEEDED', 'error', `MPPT input current ${(stringsPerMppt * m.impA).toFixed(1)} A exceeds the inverter limit of ${inv.maxInputCurrentPerMpptA} A.`));
  }
  const dcKw = (m.stcWp * d.modulesPerString * d.strings) / 1000;
  const acKw = inv.acKw * d.inverterCount;
  const ratio = dcKw / acKw;
  if (ratio > inv.maxDcAcRatio) {
    issues.push(issue('DC_AC_RATIO_HIGH', 'error', `DC/AC ratio ${ratio.toFixed(2)} exceeds the datasheet maximum ${inv.maxDcAcRatio}.`));
  }
  return { coldVocV: cv, hotVmpV: hv, minModulesPerString: min, maxModulesPerString: max, dcAcRatio: ratio, issues };
}

/**
 * Find a string layout for exactly `moduleCount` modules: equal-length strings within limits.
 * Returns null when no equal-string layout exists (sales must then adjust the module count).
 */
export function findStringDesign(m: ModuleSpec, inv: InverterSpec, moduleCount: number, inverterCount: number, t: SiteTemperatures): StringDesign | null {
  const { min, max } = stringLimits(m, inv, t);
  for (let perString = max; perString >= Math.max(min, 1); perString--) {
    if (moduleCount % perString !== 0) continue;
    const design = { modulesPerString: perString, strings: moduleCount / perString, inverterCount };
    const check = checkStringDesign(m, inv, design, t);
    if (!check.issues.some((i) => i.severity === 'error')) return design;
  }
  return null;
}

export interface PlaneStrings { planeId: string; modules: number; modulesPerString: number; strings: number; mppts: number }

export interface MultiPlaneDesign {
  inverterCount: number;
  totalMppts: number;
  planes: PlaneStrings[];
  dcAcRatio: number;
  issues: EngineIssue[];
}

/** Module counts on one plane that can be wired as equal strings within the string-length limits. */
export function stringableCounts(maxModules: number, limits: { min: number; max: number }): number[] {
  const out: number[] = [];
  for (let c = 1; c <= maxModules; c++) {
    for (let l = Math.min(limits.max, c); l >= Math.max(1, limits.min); l--) if (c % l === 0) { out.push(c); break; }
  }
  return out;
}

/**
 * Wire each roof plane on its own MPPT input(s): planes with different tilt/azimuth must not share an MPPT
 * (mismatch losses). Each plane uses equal-length strings within the voltage limits; MPPTs are distributed
 * so that no MPPT exceeds its string-count and current limits. Returns null when no valid wiring exists.
 */
export function designMultiPlane(m: ModuleSpec, inv: InverterSpec, inverterCount: number, perPlane: Array<{ planeId: string; modules: number }>, t: SiteTemperatures): MultiPlaneDesign | null {
  const { min, max } = stringLimits(m, inv, t);
  if (max < Math.max(1, min)) return null;
  const used = perPlane.filter((p) => p.modules > 0);
  const totalMppts = inv.mpptCount * inverterCount;
  if (used.length === 0 || used.length > totalMppts) return null;
  const planes: PlaneStrings[] = [];
  for (const p of used) {
    let chosen: number | null = null;
    for (let l = Math.min(max, p.modules); l >= Math.max(1, min); l--) if (p.modules % l === 0) { chosen = l; break; }
    if (chosen === null) return null;
    planes.push({ planeId: p.planeId, modules: p.modules, modulesPerString: chosen, strings: p.modules / chosen, mppts: 1 });
  }
  // distribute remaining MPPTs to the planes with the most strings per MPPT
  let spare = totalMppts - planes.length;
  const perMppt = (x: PlaneStrings) => Math.ceil(x.strings / x.mppts);
  while (spare > 0) {
    const worst = [...planes].filter((x) => x.mppts < x.strings).sort((a, b) => perMppt(b) - perMppt(a))[0];
    if (!worst || perMppt(worst) <= 1) break;
    worst.mppts++;
    spare--;
  }
  const issues: EngineIssue[] = [];
  for (const x of planes) {
    const spm = perMppt(x);
    if (spm > inv.maxStringsPerMppt || spm * m.impA > inv.maxInputCurrentPerMpptA) return null;
    const c = checkStringDesign(m, inv, { modulesPerString: x.modulesPerString, strings: x.strings, inverterCount }, t);
    // per-plane voltage checks (current checks above are per plane's own MPPTs)
    if (c.issues.some((i) => i.severity === 'error' && ['COLD_VOC_EXCEEDS_MAX', 'HOT_VMP_BELOW_MPPT'].includes(i.code))) return null;
    for (const i of c.issues) if (i.severity !== 'error' && !issues.some((j) => j.code === i.code)) issues.push(i);
  }
  const dcKw = (m.stcWp * planes.reduce((a, x) => a + x.modules, 0)) / 1000;
  const ratio = dcKw / (inv.acKw * inverterCount);
  if (ratio > inv.maxDcAcRatio) return null;
  return { inverterCount, totalMppts, planes, dcAcRatio: ratio, issues };
}
