/**
 * DEMO FIXTURES – SYNTHETIC DATA ONLY.
 * None of these values come from a real datasheet, pricebook, EVN tariff or PVGIS run. They exist so the app
 * can be exercised end-to-end before the company supplies approved data. Every object is flagged demo=true,
 * and a quote built from them is watermarked "DEMO – NOT A REAL QUOTE" and refused in production mode.
 * Real data status: BLOCKED_REAL_DATA (see docs/BLOCKERS.md).
 */
import type { BessSpec, InverterSpec, ModuleSpec } from '../engine/equipment';
import type { Pricebook } from '../engine/pricebook';
import type { Tariff } from '../engine/tariff';
import type { YieldSource } from '../engine/yieldModel';
import type { FinanceAssumptions } from '../engine/candidates';
import type { SiteTemperatures } from '../engine/electrical';

const ds = { datasheetUrl: 'demo://synthetic', version: 'DEMO-1', demo: true } as const;

export const DEMO_MODULES: ModuleSpec[] = [
  { ...ds, category: 'module', sku: 'DEMO-PV-550', brand: 'DemoSolar', model: 'DS-550M (synthetic)', stcWp: 550, lengthMm: 2278, widthMm: 1134, vocV: 49.6, vmpV: 41.9, iscA: 14.0, impA: 13.13, tempCoeffVocPctPerC: -0.27, tempCoeffVmpPctPerC: -0.35, maxSystemVoltageV: 1500 },
  { ...ds, category: 'module', sku: 'DEMO-PV-430', brand: 'DemoSolar', model: 'DS-430M (synthetic)', stcWp: 430, lengthMm: 1722, widthMm: 1134, vocV: 38.9, vmpV: 32.4, iscA: 14.1, impA: 13.28, tempCoeffVocPctPerC: -0.28, maxSystemVoltageV: 1500 },
];

export const DEMO_INVERTERS: InverterSpec[] = [
  { ...ds, category: 'inverter', sku: 'DEMO-INV-5K', brand: 'DemoInvert', model: 'DI-5K-1P (synthetic)', acKw: 5, mpptCount: 2, mpptVminV: 90, mpptVmaxV: 520, maxDcVoltageV: 600, maxInputCurrentPerMpptA: 16, maxStringsPerMppt: 1, maxDcAcRatio: 1.35, efficiencyPct: 97.5, phase: 1 },
  { ...ds, category: 'inverter', sku: 'DEMO-INV-10K', brand: 'DemoInvert', model: 'DI-10K-3P (synthetic)', acKw: 10, mpptCount: 2, mpptVminV: 160, mpptVmaxV: 950, maxDcVoltageV: 1100, maxInputCurrentPerMpptA: 30, maxStringsPerMppt: 2, maxDcAcRatio: 1.35, efficiencyPct: 98.2, phase: 3 },
  { ...ds, category: 'inverter', sku: 'DEMO-INV-20K', brand: 'DemoInvert', model: 'DI-20K-3P (synthetic)', acKw: 20, mpptCount: 2, mpptVminV: 180, mpptVmaxV: 950, maxDcVoltageV: 1100, maxInputCurrentPerMpptA: 40, maxStringsPerMppt: 3, maxDcAcRatio: 1.35, efficiencyPct: 98.4, phase: 3 },
];

export const DEMO_BESS: BessSpec[] = [
  { ...ds, category: 'bess', sku: 'DEMO-BESS-10', brand: 'DemoStore', model: 'DB-10 (synthetic)', usableKwh: 10, minSocPct: 10, maxSocPct: 95, maxChargeKw: 5, maxDischargeKw: 5, chargeEffPct: 96, dischargeEffPct: 96, degradationPctPerYear: 2 },
];

export const DEMO_PRICEBOOK: Pricebook = {
  id: 'DEMO-PB', version: '2026.12-demo', status: 'approved', validFrom: '2026-01-01', validTo: '2027-12-31',
  approvedBy: 'demo-cfo (synthetic)', approvalTimestamp: '2026-12-01T00:00:00Z', sourceDocument: 'DEMO fixture – not a company pricebook', demo: true,
  items: [
    { sku: 'DEMO-PV-550', currency: 'VND', unitCost: 2_000_000, unitSell: 2_500_000, vatRate: 0.08, laborCost: 150_000, shippingCost: 50_000 },
    { sku: 'DEMO-PV-430', currency: 'VND', unitCost: 1_600_000, unitSell: 2_000_000, vatRate: 0.08, laborCost: 150_000, shippingCost: 50_000 },
    { sku: 'DEMO-INV-5K', currency: 'VND', unitCost: 14_000_000, unitSell: 17_000_000, vatRate: 0.08, laborCost: 1_000_000, shippingCost: 200_000 },
    { sku: 'DEMO-INV-10K', currency: 'VND', unitCost: 24_000_000, unitSell: 29_000_000, vatRate: 0.08, laborCost: 1_500_000, shippingCost: 300_000 },
    { sku: 'DEMO-INV-20K', currency: 'VND', unitCost: 40_000_000, unitSell: 48_000_000, vatRate: 0.08, laborCost: 2_000_000, shippingCost: 400_000 },
    { sku: 'DEMO-BESS-10', currency: 'VND', unitCost: 60_000_000, unitSell: 72_000_000, vatRate: 0.08, laborCost: 2_000_000, shippingCost: 500_000 },
    { sku: 'DEMO-MOUNT', currency: 'VND', unitCost: 300_000, unitSell: 400_000, vatRate: 0.08, laborCost: 0, shippingCost: 20_000 },
    { sku: 'DEMO-BOS-KWP', currency: 'VND', unitCost: 1_200_000, unitSell: 1_600_000, vatRate: 0.08, laborCost: 300_000, shippingCost: 0 },
  ],
};
export const DEMO_MOUNTING_SKU = 'DEMO-MOUNT';
export const DEMO_BOS_SKU = 'DEMO-BOS-KWP';

/** Synthetic tiered tariff. NOT the EVN tariff. Real tariff: BLOCKED_REAL_DATA until an official source is loaded. */
export const DEMO_TARIFF_TIERED: Tariff = {
  id: 'DEMO-RES-TIERED', version: 'demo-1', customerCategory: 'residential (synthetic)', currency: 'VND', vatRate: 0.08,
  effectiveFrom: '2026-01-01', effectiveTo: null, sourceDocument: 'DEMO fixture – not an official tariff', reviewedBy: null, demo: true,
  kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 2000 }, { upToKwh: 300, vndPerKwh: 2600 }, { upToKwh: null, vndPerKwh: 3200 }],
};

export const DEMO_TARIFF_FLAT: Tariff = {
  id: 'DEMO-BIZ-FLAT', version: 'demo-1', customerCategory: 'business (synthetic)', currency: 'VND', vatRate: 0.08,
  effectiveFrom: '2026-01-01', effectiveTo: null, sourceDocument: 'DEMO fixture – not an official tariff', reviewedBy: null, demo: true,
  kind: 'flat', vndPerKwh: 2800,
};

export const DEMO_TARIFFS: Tariff[] = [DEMO_TARIFF_TIERED, DEMO_TARIFF_FLAT];

/** Synthetic monthly specific yield (kWh/kWp). NOT a PVGIS result. */
export function demoYield(lat: number, lon: number, tiltDeg: number, azimuthDeg: number): YieldSource {
  const base = [105, 112, 135, 138, 132, 115, 118, 117, 108, 105, 98, 96];
  // crude orientation factor for the demo only: south-facing best, north-facing worst
  const orient = 1 - 0.12 * (1 - Math.cos(((azimuthDeg - 180) * Math.PI) / 180)) / 2 - 0.002 * Math.abs(tiltDeg - 12);
  return { kind: 'demo_fixture', monthlyKwhPerKwp: base.map((v) => Math.round(v * orient * 10) / 10), lossesPct: 14, datasetVersion: null, fetchedAt: null, cacheKey: null, inputs: { lat, lon, tiltDeg, azimuthDeg }, note: 'DEMO synthetic yield – not PVGIS', state: 'DEMO' };
}

/** Finance defaults are scenario assumptions shown on every quote; CFO must approve real values. */
export const DEFAULT_FINANCE: FinanceAssumptions = {
  years: 20, discountRatePct: 10, priceEscalationPct: 3, pvDegradationPctPerYear: 0.5, opexPctOfCapexPerYear: 1, opexEscalationPct: 3,
  inverterReplacementYear: 12,
  bessReplacementYear: 10, contingencyPct: 3, approvedDiscountVnd: 0, assumedDaytimeLoadShare: 0.5,
};

/** Screening temperatures (°C). Replace with site climate data approved by the engineer. */
export const DEFAULT_TEMPS: SiteTemperatures = { minCellTempC: 10, maxCellTempC: 70 };
