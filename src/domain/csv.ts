/**
 * CSV import for catalog, pricebook, bills and interval load (schemas from 10_TEMPLATES).
 * Imports are a two-step flow: (1) parse + suggest a column mapping, (2) a human confirms the mapping,
 * then rows are validated. Nothing imported is "approved" until a CFO/engineer approves it in the app.
 */
import type { BessSpec, InverterSpec, ModuleSpec } from '../engine/equipment';
import type { Pricebook, PricebookItem } from '../engine/pricebook';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

export const CATALOG_FIELDS = ['sku', 'category', 'brand', 'model', 'manufacturer', 'datasheet_url', 'version', 'effective_from', 'effective_to', 'unit', 'stc_wp', 'length_mm', 'width_mm', 'voc_v', 'vmp_v', 'isc_a', 'imp_a', 'temp_coeff_voc_pct_c', 'max_system_voltage_v', 'notes',
  // Extension columns (documented in docs/DATA_MODEL.md) needed for inverter/BESS screening:
  'temp_coeff_vmp_pct_c', 'ac_kw', 'mppt_count', 'mppt_vmin_v', 'mppt_vmax_v', 'max_dc_voltage_v', 'max_input_current_per_mppt_a', 'max_strings_per_mppt', 'max_dc_ac_ratio', 'efficiency_pct', 'phase',
  'usable_kwh', 'min_soc_pct', 'max_soc_pct', 'max_charge_kw', 'max_discharge_kw', 'charge_eff_pct', 'discharge_eff_pct', 'degradation_pct_per_year'] as const;
export const PRICEBOOK_FIELDS = ['pricebook_id', 'version', 'sku', 'currency', 'unit_cost', 'unit_sell', 'vat_rate', 'labor_cost', 'shipping_cost', 'valid_from', 'valid_to', 'approved_by', 'approval_timestamp', 'source_document'] as const;
export const BILL_FIELDS = ['customer_id', 'site_id', 'period_start', 'period_end', 'kwh', 'total_vnd', 'tariff_id', 'source_document', 'confirmed_by', 'confirmed_at'] as const;
export const INTERVAL_FIELDS = ['site_id', 'timestamp_iso', 'interval_minutes', 'energy_kwh', 'quality_flag', 'source'] as const;

const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** Suggest header → field mapping (exact normalised match only; the user confirms or edits). */
export function suggestMapping(headers: readonly string[], fields: readonly string[]): Record<string, number | null> {
  const idx = new Map(headers.map((h, i) => [norm(h), i]));
  return Object.fromEntries(fields.map((f) => [f, idx.get(f) ?? null]));
}

export interface RowError { row: number; field: string; message: string }

type Mapping = Record<string, number | null>;
const get = (r: readonly string[], m: Mapping, f: string): string => { const i = m[f]; return i === null || i === undefined ? '' : (r[i] ?? '').trim(); };
const num = (r: readonly string[], m: Mapping, f: string, row: number, errs: RowError[], opts: { required?: boolean; min?: number; max?: number } = {}): number => {
  const raw = get(r, m, f);
  if (raw === '') { if (opts.required) errs.push({ row, field: f, message: 'required' }); return NaN; }
  const v = Number(raw.replace(/_/g, ''));
  if (!Number.isFinite(v)) { errs.push({ row, field: f, message: `not a number: "${raw}"` }); return NaN; }
  if (opts.min !== undefined && v < opts.min) errs.push({ row, field: f, message: `must be ≥ ${opts.min}` });
  if (opts.max !== undefined && v > opts.max) errs.push({ row, field: f, message: `must be ≤ ${opts.max}` });
  return v;
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function importCatalog(rows: string[][], m: Mapping, opts: { demo: boolean }): { items: Array<ModuleSpec | InverterSpec | BessSpec>; errors: RowError[] } {
  const items: Array<ModuleSpec | InverterSpec | BessSpec> = [];
  const errors: RowError[] = [];
  rows.slice(1).forEach((r, k) => {
    const row = k + 2;
    const errs: RowError[] = [];
    const sku = get(r, m, 'sku');
    if (!sku) errs.push({ row, field: 'sku', message: 'required' });
    const base = { sku, brand: get(r, m, 'brand'), model: get(r, m, 'model'), datasheetUrl: get(r, m, 'datasheet_url'), version: get(r, m, 'version'), demo: opts.demo };
    if (!base.version) errs.push({ row, field: 'version', message: 'datasheet version required' });
    if (!base.datasheetUrl && !opts.demo) errs.push({ row, field: 'datasheet_url', message: 'datasheet source required' });
    const cat = get(r, m, 'category').toLowerCase();
    const n = (f: string, o: { required?: boolean; min?: number; max?: number } = { required: true, min: 0 }) => num(r, m, f, row, errs, o);
    if (cat === 'module') {
      const tvmp = get(r, m, 'temp_coeff_vmp_pct_c');
      const spec: ModuleSpec = { ...base, category: 'module', stcWp: n('stc_wp'), lengthMm: n('length_mm'), widthMm: n('width_mm'), vocV: n('voc_v'), vmpV: n('vmp_v'), iscA: n('isc_a'), impA: n('imp_a'), tempCoeffVocPctPerC: n('temp_coeff_voc_pct_c', { required: true, max: 0 }), maxSystemVoltageV: n('max_system_voltage_v') };
      if (tvmp) spec.tempCoeffVmpPctPerC = n('temp_coeff_vmp_pct_c', { required: true, max: 0 });
      if (spec.vmpV > spec.vocV) errs.push({ row, field: 'vmp_v', message: 'Vmp cannot exceed Voc' });
      items.push(spec);
    } else if (cat === 'inverter') {
      const phase = n('phase');
      items.push({ ...base, category: 'inverter', acKw: n('ac_kw'), mpptCount: n('mppt_count', { required: true, min: 1 }), mpptVminV: n('mppt_vmin_v'), mpptVmaxV: n('mppt_vmax_v'), maxDcVoltageV: n('max_dc_voltage_v'), maxInputCurrentPerMpptA: n('max_input_current_per_mppt_a'), maxStringsPerMppt: n('max_strings_per_mppt', { required: true, min: 1 }), maxDcAcRatio: n('max_dc_ac_ratio', { required: true, min: 0.5, max: 3 }), efficiencyPct: n('efficiency_pct', { required: true, min: 50, max: 100 }), phase: phase === 3 ? 3 : 1 });
      if (phase !== 1 && phase !== 3) errs.push({ row, field: 'phase', message: 'must be 1 or 3' });
    } else if (cat === 'bess') {
      items.push({ ...base, category: 'bess', usableKwh: n('usable_kwh'), minSocPct: n('min_soc_pct', { required: true, min: 0, max: 100 }), maxSocPct: n('max_soc_pct', { required: true, min: 0, max: 100 }), maxChargeKw: n('max_charge_kw'), maxDischargeKw: n('max_discharge_kw'), chargeEffPct: n('charge_eff_pct', { required: true, min: 1, max: 100 }), dischargeEffPct: n('discharge_eff_pct', { required: true, min: 1, max: 100 }), degradationPctPerYear: n('degradation_pct_per_year', { required: true, min: 0, max: 20 }) });
    } else if (cat === 'mounting' || cat === 'bos' || cat === 'accessory') {
      // priced accessories: catalog entry carries no electrical data
    } else errs.push({ row, field: 'category', message: `unknown category "${cat}" (module|inverter|bess|mounting|bos|accessory)` });
    errors.push(...errs);
  });
  return { items: errors.length ? [] : items, errors };
}

/** Import one pricebook (all rows must share pricebook_id + version). Imported pricebooks start as DRAFT. */
export function importPricebook(rows: string[][], m: Mapping, opts: { demo: boolean }): { pricebook: Pricebook | null; errors: RowError[] } {
  const errors: RowError[] = [];
  const items: PricebookItem[] = [];
  let head: { id: string; version: string; validFrom: string; validTo: string; source: string } | null = null;
  rows.slice(1).forEach((r, k) => {
    const row = k + 2;
    const id = get(r, m, 'pricebook_id');
    const version = get(r, m, 'version');
    const validFrom = get(r, m, 'valid_from');
    const validTo = get(r, m, 'valid_to');
    if (!head) head = { id, version, validFrom, validTo, source: get(r, m, 'source_document') };
    else if (head.id !== id || head.version !== version || head.validFrom !== validFrom || head.validTo !== validTo) errors.push({ row, field: 'pricebook_id', message: 'all rows must share pricebook_id, version and validity' });
    if (!DATE.test(validFrom)) errors.push({ row, field: 'valid_from', message: 'YYYY-MM-DD required' });
    if (!DATE.test(validTo)) errors.push({ row, field: 'valid_to', message: 'YYYY-MM-DD required' });
    const currency = get(r, m, 'currency').toUpperCase();
    if (currency !== 'VND') errors.push({ row, field: 'currency', message: 'only VND is supported' });
    const sku = get(r, m, 'sku');
    if (!sku) errors.push({ row, field: 'sku', message: 'required' });
    items.push({ sku, currency: 'VND', unitCost: num(r, m, 'unit_cost', row, errors, { required: true, min: 0 }), unitSell: num(r, m, 'unit_sell', row, errors, { required: true, min: 0 }), vatRate: num(r, m, 'vat_rate', row, errors, { required: true, min: 0, max: 0.99 }), laborCost: num(r, m, 'labor_cost', row, errors, { min: 0 }) || 0, shippingCost: num(r, m, 'shipping_cost', row, errors, { min: 0 }) || 0 });
  });
  const h = head as { id: string; version: string; validFrom: string; validTo: string; source: string } | null;
  if (!h) return { pricebook: null, errors: [{ row: 1, field: '*', message: 'no data rows' }] };
  if (errors.length) return { pricebook: null, errors };
  return { pricebook: { id: h.id, version: h.version, status: 'draft', validFrom: h.validFrom, validTo: h.validTo, approvedBy: null, approvalTimestamp: null, sourceDocument: h.source, demo: opts.demo, items }, errors };
}

export interface BillRow { periodStart: string; periodEnd: string; kwh: number; totalVnd: number; tariffId: string; sourceDocument: string; confirmedBy: string | null }

export function importBills(rows: string[][], m: Mapping): { bills: BillRow[]; errors: RowError[] } {
  const errors: RowError[] = [];
  const bills: BillRow[] = rows.slice(1).map((r, k) => {
    const row = k + 2;
    const periodStart = get(r, m, 'period_start');
    const periodEnd = get(r, m, 'period_end');
    if (!DATE.test(periodStart) || !DATE.test(periodEnd) || periodEnd < periodStart) errors.push({ row, field: 'period_start', message: 'valid YYYY-MM-DD period required (end ≥ start)' });
    return { periodStart, periodEnd, kwh: num(r, m, 'kwh', row, errors, { required: true, min: 0 }), totalVnd: num(r, m, 'total_vnd', row, errors, { required: true, min: 0 }), tariffId: get(r, m, 'tariff_id'), sourceDocument: get(r, m, 'source_document'), confirmedBy: get(r, m, 'confirmed_by') || null };
  });
  return { bills: errors.length ? [] : bills, errors };
}

export interface IntervalImport { startIso: string; intervalMinutes: number; values: number[]; flagged: number }

/** Interval load: rows must be contiguous at a single interval. Aggregated to hourly for the engine. */
export function importInterval(rows: string[][], m: Mapping): { data: IntervalImport | null; errors: RowError[] } {
  const errors: RowError[] = [];
  const data = rows.slice(1).map((r, k) => ({ row: k + 2, t: Date.parse(get(r, m, 'timestamp_iso')), interval: num(r, m, 'interval_minutes', k + 2, errors, { required: true, min: 1 }), kwh: num(r, m, 'energy_kwh', k + 2, errors, { required: true, min: 0 }), flag: get(r, m, 'quality_flag') }));
  if (data.length === 0) return { data: null, errors: [{ row: 1, field: '*', message: 'no data rows' }] };
  const interval = data[0]!.interval;
  if (![5, 10, 15, 30, 60].includes(interval)) errors.push({ row: 2, field: 'interval_minutes', message: 'must be 5, 10, 15, 30 or 60' });
  data.forEach((d, i) => {
    if (!Number.isFinite(d.t)) errors.push({ row: d.row, field: 'timestamp_iso', message: 'invalid ISO timestamp (include the UTC offset)' });
    if (d.interval !== interval) errors.push({ row: d.row, field: 'interval_minutes', message: 'mixed intervals' });
    if (i > 0 && Number.isFinite(d.t) && d.t - data[i - 1]!.t !== interval * 60000) errors.push({ row: d.row, field: 'timestamp_iso', message: 'gap, overlap or unsorted timestamp' });
  });
  if (errors.length) return { data: null, errors: errors.slice(0, 50) };
  return { data: { startIso: new Date(data[0]!.t).toISOString(), intervalMinutes: interval, values: data.map((d) => d.kwh), flagged: data.filter((d) => d.flag && d.flag.toLowerCase() !== 'ok').length }, errors };
}

/** Sum an interval series into hourly buckets (interval must divide 60). */
export function toHourly(values: readonly number[], intervalMinutes: number): number[] {
  const per = 60 / intervalMinutes;
  const out: number[] = [];
  for (let i = 0; i < values.length; i += per) out.push(values.slice(i, i + per).reduce((a, v) => a + v, 0));
  return out;
}
