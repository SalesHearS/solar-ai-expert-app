/**
 * DEMO-only simulated external services. They exercise the real adapters (fetchPvgis parsing, retries and
 * timeouts; the OCR schema and human-confirmation gate) without any network call or cost. Every value they
 * produce is labelled DEMO / SIMULATED and can never pass as verified data.
 */
import { fetchPvgis, type FetchLike, type PvgisParams, type YieldResult } from '../domain/pvgis';
import { parseExtraction, type BillExtraction } from '../domain/ocr';
import { demoYield } from '../fixtures/demo';

export type SimulatedPvgisMode = 'ok' | 'timeout' | 'server_error';

/** A fake fetch that answers like PVGIS PVcalc (or hangs / fails, to show the fallback). */
export function simulatedPvgisFetch(mode: SimulatedPvgisMode): FetchLike {
  return async (url, init) => {
    if (mode === 'timeout') {
      return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    if (mode === 'server_error') return { ok: false, status: 503, json: async () => ({}) };
    const q = new URL(url).searchParams;
    const lat = Number(q.get('lat'));
    const lon = Number(q.get('lon'));
    const tilt = Number(q.get('angle'));
    const azimuth = (Number(q.get('aspect')) + 180 + 360) % 360;
    const y = demoYield(lat, lon, tilt, azimuth);
    return { ok: true, status: 200, json: async () => ({ inputs: { meteo_data: { radiation_db: 'SIMULATED-DEMO', year_min: 2005, year_max: 2023 } }, outputs: { monthly: { fixed: y.monthlyKwhPerKwp.map((E_m, i) => ({ month: i + 1, E_m })) } } }) };
  };
}

/** Run the real PVGIS adapter against the simulator; the result is relabelled DEMO. */
export async function simulatedPvgis(p: PvgisParams, mode: SimulatedPvgisMode, now: () => string = () => new Date().toISOString()): Promise<YieldResult> {
  const r = await fetchPvgis(p, { fetch: simulatedPvgisFetch(mode), now, timeoutMs: mode === 'timeout' ? 300 : 2000, retries: 1, sleep: async () => undefined });
  if (!r.ok) return r;
  return { ...r, yield: { ...r.yield, state: 'DEMO', datasetVersion: `${r.yield.datasetVersion} (simulated)`, note: 'SIMULATED PVGIS response for the DEMO – not real irradiation data' } };
}

/**
 * Simulated bill reading: returns a schema-valid extraction with deliberately LOW confidence and a plausible but
 * synthetic kWh, so the person must check and correct it against the bill before confirming.
 */
export async function simulatedBillOcr(file: { name: string; size: number }, periodHint: { start: string; end: string }): Promise<{ ok: true; value: BillExtraction } | { ok: false; error: string }> {
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: 'File too large (max 5 MB).' };
  if (/not[-_ ]?a[-_ ]?bill/i.test(file.name)) return parseExtraction({ document_type: 'not_a_bill', period_start: null, period_end: null, kwh: null, total_vnd: null, customer_code: null, tariff_label: null, confidence: 0.9, evidence: [], warnings: [] });
  const kwh = 300 + (file.size % 400);
  return parseExtraction({
    document_type: 'electricity_bill', period_start: periodHint.start, period_end: periodHint.end, kwh, total_vnd: kwh * 2900,
    customer_code: null, tariff_label: 'SIMULATED – check against the bill', confidence: 0.55,
    evidence: [{ field: 'kwh', text: `SIMULATED reading of ${file.name}` }], warnings: ['Simulated OCR for the DEMO: every value must be checked against the bill before confirming.'],
  });
}
