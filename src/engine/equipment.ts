/** Equipment specifications. Values must come from an approved datasheet; DEMO fixtures are labelled. */
export interface DatasheetRef {
  sku: string;
  brand: string;
  model: string;
  datasheetUrl: string;
  version: string;
  /** true only for synthetic DEMO fixtures; a demo item can never be used in an issued customer quote. */
  demo: boolean;
}

export interface ModuleSpec extends DatasheetRef {
  category: 'module';
  stcWp: number;
  lengthMm: number;
  widthMm: number;
  vocV: number;
  vmpV: number;
  iscA: number;
  impA: number;
  tempCoeffVocPctPerC: number;
  /** Optional; when absent the engine uses tempCoeffVocPctPerC as a documented proxy for Vmp. */
  tempCoeffVmpPctPerC?: number;
  maxSystemVoltageV: number;
}

export interface InverterSpec extends DatasheetRef {
  category: 'inverter';
  acKw: number;
  mpptCount: number;
  mpptVminV: number;
  mpptVmaxV: number;
  maxDcVoltageV: number;
  maxInputCurrentPerMpptA: number;
  maxStringsPerMppt: number;
  maxDcAcRatio: number;
  efficiencyPct: number;
  phase: 1 | 3;
}

export interface BessSpec extends DatasheetRef {
  category: 'bess';
  usableKwh: number;
  minSocPct: number;
  maxSocPct: number;
  maxChargeKw: number;
  maxDischargeKw: number;
  chargeEffPct: number;
  dischargeEffPct: number;
  degradationPctPerYear: number;
}

export type EquipmentSpec = ModuleSpec | InverterSpec | BessSpec;
