/**
 * Immutable quote snapshots. Issuing a quote freezes every input and output that the customer sees,
 * the pricebook/tariff/engine versions and a source manifest, then hashes the canonical JSON with SHA-256.
 * A revision is always a new version; an issued version is never modified.
 */
import type { EngineOutput, Option } from '../engine/candidates';
import type { RoofPlaneInput } from '../engine/roof';
import type { VerificationState, EngineIssue } from '../engine/issues';
import { ENGINE_VERSION } from '../engine/version';
import { addDays, localDate } from '../engine/time';
import { canonicalJson, deepFreeze, sha256Hex } from './canonical';
import { co2Avoided, type Co2Figures, type GridFactor } from './esg';

export const DISCLAIMER =
  'This is a preliminary advisory design and quotation based on information available at the issue date. It does not replace on-site verification, structural assessment, detailed electrical engineering, fire safety review or approval for grid interconnection. Prices and projected energy output may change following verification of equipment, site conditions and commercial terms.';

export const CANONICALIZATION = 'sorted-keys-json-v1';

export interface SourceManifestEntry { item: string; source: string; version: string | null; state: VerificationState }

export interface OptionSnapshot {
  tier: Option['tier'];
  objective: string;
  explanation: string[];
  design: null | {
    module: { sku: string; label: string; stcWp: number; datasheetVersion: string; demo: boolean };
    moduleCount: number;
    dcKwp: number;
    inverter: { sku: string; label: string; acKw: number; count: number; datasheetVersion: string; demo: boolean };
    strings: { modulesPerString: number; strings: number };
    stringPlan: Array<{ planeId: string; modules: number; modulesPerString: number; strings: number; mppts: number }>;
    bess: { sku: string; label: string; usableKwh: number; units: number } | null;
    perPlane: Array<{ planeId: string; modules: number; kwp: number }>;
    /** Optional for snapshots issued before engine 1.1. */
    layout?: Array<{ planeId: string; orientation: string; placements: Array<{ x: number; y: number; w: number; h: number }> }>;
    energy: { annualPvKwh: number; monthlyPvKwh: number[]; annualSelfKwh: number; annualExportKwh: number; annualCurtailedKwh: number; selfConsumptionRatio: number | null; selfSufficiencyRatio: number | null; selfUseState: VerificationState };
    bessDispatch: null | { units: number; capacityKwh: number; reservePct: number; annualChargeKwh: number; annualDischargeKwh: number; lossesKwh: number; year1SavingsVnd: number; incrementalNpvVnd: number; avgSocByHourKwh: number[]; state: VerificationState };
    bom: Array<{ sku: string; description: string; qty: number; unit: string; unitSellVnd: number; amountVnd: number; laborVnd: number; shippingVnd: number; vatVnd: number }>;
    capex: { equipmentVnd: number; laborVnd: number; shippingVnd: number; vatVnd: number; contingencyVnd: number; discountVnd: number; totalVnd: number };
    internal: { costVnd: number; marginVnd: number };
    finance: { year1SavingsVnd: number; npvVnd: number; irrPct: number | null; irrNote: string | null; simplePaybackYears: number | null; discountedPaybackYears: number | null; cashflowsVnd: number[] };
    sensitivity: Array<{ variable: string; changePct: number; npvVnd: number; simplePaybackYears: number | null }>;
  };
}

export interface QuoteSnapshot {
  schema_version: 1;
  tenant_id: string;
  quote_id: string;
  lead_id: string;
  version: number;
  report_id: string;
  issued_at: string;
  issued_by_uid: string;
  issued_by_name: string;
  valid_until_local_date: string;
  approval_status: 'pending_approval' | 'approved' | 'not_required';
  demo: boolean;
  customer: { name: string; address: string };
  site: { address: string; lat: number | null; lon: number | null; mapsUrl: string | null; buildingType: string };
  roofPlanes: RoofPlaneInput[];
  billing: { billsCount: number; monthlyKwh: number[]; tariffId: string; tariffVersion: string; hasIntervalData: boolean };
  engine_version: string;
  pricebook: { id: string; version: string; demo: boolean };
  tariff: { id: string; version: string; demo: boolean };
  options: OptionSnapshot[];
  assumptions: string[];
  issues: EngineIssue[];
  missing_data: string[];
  source_manifest: SourceManifestEntry[];
  disclaimer: string;
  /** Avoided CO2 per option (optional; versions issued before ESG figures have none). */
  esg?: QuoteEsg;
}

export interface QuoteEsg { gridFactor: GridFactor; years: number; perTier: Array<{ tier: Option['tier']; co2: Co2Figures | null }> }

export interface QuoteVersion { snapshot: QuoteSnapshot; content_hash: string; hash_algorithm: 'SHA-256'; canonicalization: string }

export class QuoteBlockedError extends Error {
  constructor(public readonly reasons: string[]) {
    super(`Quote blocked: ${reasons.join('; ')}`);
  }
}

export function snapshotOptions(out: EngineOutput): OptionSnapshot[] {
  return out.options.map((o) => {
    const c = o.candidate;
    return {
      tier: o.tier, objective: o.objective, explanation: [...o.explanation],
      design: c === null ? null : {
        module: { sku: c.module.sku, label: `${c.module.brand} ${c.module.model}`, stcWp: c.module.stcWp, datasheetVersion: c.module.version, demo: c.module.demo },
        moduleCount: c.moduleCount, dcKwp: round(c.dcKwp, 3),
        inverter: { sku: c.inverter.sku, label: `${c.inverter.brand} ${c.inverter.model}`, acKw: c.inverter.acKw, count: c.inverterCount, datasheetVersion: c.inverter.version, demo: c.inverter.demo },
        strings: { modulesPerString: c.strings.modulesPerString, strings: c.strings.strings },
        stringPlan: c.stringPlan.planes.map((p) => ({ ...p })),
        bess: c.bess ? { sku: c.bess.spec.sku, label: `${c.bess.spec.brand} ${c.bess.spec.model}`, usableKwh: c.bess.spec.usableKwh, units: c.bess.units } : null,
        perPlane: c.perPlane.map((p) => ({ ...p, kwp: round(p.kwp, 3) })),
        layout: c.layout.map((l) => ({ planeId: l.planeId, orientation: l.orientation, placements: l.placements.map((r) => ({ x: round(r.x, 3), y: round(r.y, 3), w: round(r.w, 3), h: round(r.h, 3) })) })),
        energy: { annualPvKwh: Math.round(c.annualPvKwh), monthlyPvKwh: c.monthlyPvKwh.map((v) => Math.round(v)), annualSelfKwh: Math.round(c.annualSelfKwh), annualExportKwh: Math.round(c.annualExportKwh), annualCurtailedKwh: Math.round(c.annualCurtailedKwh), selfConsumptionRatio: c.selfConsumptionRatio === null ? null : round(c.selfConsumptionRatio, 4), selfSufficiencyRatio: c.selfSufficiencyRatio === null ? null : round(c.selfSufficiencyRatio, 4), selfUseState: c.selfUseState },
        bessDispatch: c.bessDispatch ? { ...c.bessDispatch, capacityKwh: round(c.bessDispatch.capacityKwh, 2), annualChargeKwh: Math.round(c.bessDispatch.annualChargeKwh), annualDischargeKwh: Math.round(c.bessDispatch.annualDischargeKwh), lossesKwh: Math.round(c.bessDispatch.lossesKwh), avgSocByHourKwh: c.bessDispatch.avgSocByHourKwh.map((v) => round(v, 2)) } : null,
        bom: c.capex.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, unit: l.unit, unitSellVnd: l.unitSellVnd, amountVnd: l.amountVnd, laborVnd: l.laborVnd, shippingVnd: l.shippingVnd, vatVnd: l.vatVnd })),
        capex: { equipmentVnd: c.capex.equipmentVnd, laborVnd: c.capex.laborVnd, shippingVnd: c.capex.shippingVnd, vatVnd: c.capex.vatVnd, contingencyVnd: c.capex.contingencyVnd, discountVnd: c.capex.discountVnd, totalVnd: c.capex.totalVnd },
        internal: { costVnd: c.capex.internalCostVnd, marginVnd: c.capex.marginVnd },
        finance: { year1SavingsVnd: c.year1SavingsVnd, npvVnd: c.finance.npvVnd, irrPct: c.finance.irr.irrPct, irrNote: c.finance.irr.reason, simplePaybackYears: c.finance.simplePaybackYears, discountedPaybackYears: c.finance.discountedPaybackYears, cashflowsVnd: [...c.finance.flows] },
        sensitivity: c.sensitivity.map((s) => ({ ...s })),
      },
    };
  });
}

function round(v: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
}

export interface IssueQuoteParams {
  tenant_id: string;
  quote_id: string;
  lead_id: string;
  issued_by_uid: string;
  issued_by_name: string;
  now: string;
  validityDays: number;
  existingVersions: readonly number[];
  engineOutput: EngineOutput;
  customer: QuoteSnapshot['customer'];
  site: QuoteSnapshot['site'];
  roofPlanes: RoofPlaneInput[];
  billing: QuoteSnapshot['billing'];
  pricebook: QuoteSnapshot['pricebook'];
  tariff: QuoteSnapshot['tariff'];
  assumptions: string[];
  sourceManifest: SourceManifestEntry[];
  consentGiven: boolean;
  /** Server/production refuses DEMO inputs; DEMO mode allows them with a DEMO watermark. */
  allowDemo: boolean;
  requiresApproval: boolean;
  /** When given, avoided CO2 per option is frozen into the snapshot. */
  esg?: { gridFactor: GridFactor; years: number; degradationPctPerYear: number };
}

export function reportId(issuedAt: string, quoteId: string, version: number): string {
  return `SAE-${localDate(issuedAt).replace(/-/g, '')}-${quoteId.slice(0, 8).toUpperCase()}-V${version}`;
}

export async function issueQuote(p: IssueQuoteParams): Promise<QuoteVersion> {
  const reasons: string[] = [];
  if (p.engineOutput.blocked) reasons.push('engine output is blocked');
  const errs = p.engineOutput.issues.filter((i) => i.severity === 'error');
  if (errs.length) reasons.push(...errs.map((e) => e.message));
  if (!p.consentGiven) reasons.push('customer consent has not been recorded');
  const demo = p.pricebook.demo || p.tariff.demo || p.engineOutput.yieldState === 'DEMO' || p.sourceManifest.some((s) => s.state === 'DEMO');
  if (demo && !p.allowDemo) reasons.push('DEMO data cannot be used in a production quote');
  if (p.sourceManifest.some((s) => s.state === 'BLOCKED_REAL_DATA')) reasons.push('required real data is missing (BLOCKED_REAL_DATA)');
  if (!(p.validityDays >= 1 && p.validityDays <= 90)) reasons.push('validity must be 1–90 days');
  if (reasons.length) throw new QuoteBlockedError(reasons);
  const version = (p.existingVersions.length ? Math.max(...p.existingVersions) : 0) + 1;
  const snapshot: QuoteSnapshot = {
    schema_version: 1,
    tenant_id: p.tenant_id, quote_id: p.quote_id, lead_id: p.lead_id, version,
    report_id: reportId(p.now, p.quote_id, version),
    issued_at: p.now, issued_by_uid: p.issued_by_uid, issued_by_name: p.issued_by_name,
    valid_until_local_date: addDays(localDate(p.now), p.validityDays),
    approval_status: p.requiresApproval ? 'pending_approval' : 'not_required',
    demo,
    customer: { ...p.customer }, site: { ...p.site }, roofPlanes: structuredClone(p.roofPlanes), billing: structuredClone(p.billing),
    engine_version: p.engineOutput.engineVersion ?? ENGINE_VERSION,
    pricebook: { ...p.pricebook }, tariff: { ...p.tariff },
    options: snapshotOptions(p.engineOutput),
    assumptions: [...p.assumptions], issues: structuredClone(p.engineOutput.issues), missing_data: [...p.engineOutput.missingData],
    source_manifest: p.sourceManifest.map((s) => ({ ...s })),
    disclaimer: DISCLAIMER,
  };
  if (p.esg) {
    const e = p.esg;
    snapshot.esg = { gridFactor: { ...e.gridFactor }, years: e.years, perTier: snapshot.options.map((o) => ({ tier: o.tier, co2: o.design ? co2Avoided(o.design.energy.annualSelfKwh, e.gridFactor, e.years, e.degradationPctPerYear) : null })) };
  }
  const content_hash = await sha256Hex(canonicalJson(snapshot));
  return deepFreeze({ snapshot, content_hash, hash_algorithm: 'SHA-256', canonicalization: CANONICALIZATION });
}

export async function verifyQuote(q: QuoteVersion): Promise<boolean> {
  return (await sha256Hex(canonicalJson(q.snapshot))) === q.content_hash;
}
