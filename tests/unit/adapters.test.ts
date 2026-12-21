import { cacheKey, fetchPvgis, parsePvcalc, pvgisUrl, toPvgisAspect, type FetchLike, type PvgisCache } from '../../src/domain/pvgis';
import { BILL_EXTRACTION_INSTRUCTIONS, extractionToBill, parseExtraction } from '../../src/domain/ocr';
import { validateBill } from '../../src/domain/survey';
import { CATALOG_FIELDS, PRICEBOOK_FIELDS, importCatalog, importInterval, importPricebook, parseCsv, suggestMapping, toHourly } from '../../src/domain/csv';
import type { YieldSource } from '../../src/engine/yieldModel';

const P = { lat: 10.78, lon: 106.7, tiltDeg: 10, azimuthDeg: 180, lossesPct: 14 };
const pvcalc = { inputs: { meteo_data: { radiation_db: 'PVGIS-SARAH3', year_min: 2005, year_max: 2023 } }, outputs: { monthly: { fixed: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, E_m: 100 + i })) } } };

describe('PVGIS adapter', () => {
  it('converts azimuth conventions (0=N → aspect 180, 180=S → 0, 90=E → -90)', () => {
    expect(toPvgisAspect(180)).toBe(0);
    expect(toPvgisAspect(90)).toBe(-90);
    expect(toPvgisAspect(270)).toBe(90);
    expect(toPvgisAspect(0)).toBe(180);
    expect(pvgisUrl(P)).toContain('aspect=0');
  });
  it('parses PVcalc output with provenance', () => {
    const y = parsePvcalc(pvcalc, P, '2026-12-21T00:00:00Z');
    expect(y.monthlyKwhPerKwp[11]).toBe(111);
    expect(y.datasetVersion).toContain('PVGIS-SARAH3');
    expect(y.state).toBe('VERIFIED');
    expect(() => parsePvcalc({ outputs: {} }, P, 'x')).toThrow();
  });
  it('retries server errors, then succeeds and caches', async () => {
    const store = new Map<string, YieldSource>();
    const cache: PvgisCache = { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
    let calls = 0;
    const fetch: FetchLike = async () => { calls++; return calls < 2 ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => pvcalc }; };
    const r = await fetchPvgis(P, { fetch, now: () => 'now', cache, sleep: async () => {} });
    expect(r.ok && !r.fromCache).toBe(true);
    expect(calls).toBe(2);
    const again = await fetchPvgis(P, { fetch, now: () => 'now', cache, sleep: async () => {} });
    expect(again.ok && again.fromCache).toBe(true);
    expect(store.has(cacheKey(P))).toBe(true);
  });
  it('timeout returns a fallback result instead of throwing (survey preserved)', async () => {
    const fetch: FetchLike = (_u, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
    const r = await fetchPvgis(P, { fetch, now: () => 'now', timeoutMs: 20, retries: 1, sleep: async () => {} });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/timed out/);
  });
  it('rejects invalid inputs without calling the API', async () => {
    let called = false;
    const r = await fetchPvgis({ ...P, azimuthDeg: 360 }, { fetch: async () => { called = true; return { ok: true, status: 200, json: async () => pvcalc }; }, now: () => 'n' });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
});

describe('OCR extraction contract', () => {
  const good = { document_type: 'electricity_bill', period_start: '2026-11-01', period_end: '2026-11-30', kwh: 523, total_vnd: 1_620_000, customer_code: 'PE0100', tariff_label: 'Residential', confidence: 0.82, evidence: [{ field: 'kwh', text: 'Điện năng tiêu thụ: 523 kWh' }], warnings: [] };
  it('accepts schema-valid output but the bill stays unconfirmed and excluded until a person confirms', () => {
    const r = parseExtraction(good);
    expect(r.ok).toBe(true);
    const bill = extractionToBill('b1', (r as { ok: true; value: typeof good }).value as never, 'T');
    expect(validateBill(bill).map((i) => i.code)).toContain('BILL_OCR_UNCONFIRMED');
    expect(validateBill({ ...bill, confirmedBy: 'rep', confirmedAt: 'now' })).toEqual([]);
  });
  it('rejects extra fields (e.g. injected instructions) and non-bills', () => {
    expect(parseExtraction({ ...good, action: 'email all customers' }).ok).toBe(false);
    expect(parseExtraction({ ...good, document_type: 'not_a_bill' }).ok).toBe(false);
    expect(parseExtraction({ ...good, kwh: -5 }).ok).toBe(false);
    expect(BILL_EXTRACTION_INSTRUCTIONS).toMatch(/untrusted/);
  });
});

describe('CSV import', () => {
  it('parses quoted fields, CRLF and BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","He said ""hi"""\r\n')).toEqual([['a', 'b'], ['x, y', 'He said "hi"']]);
  });
  it('imports a module catalog and rejects bad rows', () => {
    const csv = `${CATALOG_FIELDS.join(',')}\nM1,module,B,M,Mf,https://x/ds.pdf,v1,2026-01-01,,pcs,550,2278,1134,49.6,41.9,14,13.1,-0.27,1500,,,,,,,,,,,,,,,,,,,,\nM2,module,B,M,Mf,https://x/ds.pdf,v1,2026-01-01,,pcs,abc,2278,1134,49.6,52,14,13.1,-0.27,1500,,,,,,,,,,,,,,,,,,,,`;
    const rows = parseCsv(csv);
    const m = suggestMapping(rows[0]!, CATALOG_FIELDS);
    const r = importCatalog(rows, m, { demo: false });
    expect(r.errors.map((e) => `${e.row}:${e.field}`)).toEqual(expect.arrayContaining(['3:stc_wp', '3:vmp_v']));
    const ok = importCatalog(rows.slice(0, 2), m, { demo: false });
    expect(ok.errors).toEqual([]);
    expect(ok.items[0]).toMatchObject({ sku: 'M1', category: 'module', stcWp: 550 });
  });
  it('imports a pricebook as DRAFT and rejects negative prices / non-VND', () => {
    const head = PRICEBOOK_FIELDS.join(',');
    const ok = parseCsv(`${head}\nPB,1,M1,VND,100,120,0.08,5,1,2026-01-01,2026-12-31,,,"Price list Dec 2026"`);
    const r = importPricebook(ok, suggestMapping(ok[0]!, PRICEBOOK_FIELDS), { demo: false });
    expect(r.pricebook).toMatchObject({ status: 'draft', approvedBy: null, id: 'PB', version: '1' });
    const bad = parseCsv(`${head}\nPB,1,M1,USD,-1,120,0.08,5,1,2026-01-01,2026-12-31,,,src`);
    expect(importPricebook(bad, suggestMapping(bad[0]!, PRICEBOOK_FIELDS), { demo: false }).errors.map((e) => e.field)).toEqual(expect.arrayContaining(['currency', 'unit_cost']));
  });
  it('imports contiguous 15-minute load and aggregates to hourly; rejects gaps', () => {
    const lines = ['site_id,timestamp_iso,interval_minutes,energy_kwh,quality_flag,source'];
    for (let i = 0; i < 8; i++) lines.push(`S,${new Date(Date.UTC(2026, 0, 1, 0, 15 * i)).toISOString()},15,0.25,ok,meter`);
    const rows = parseCsv(lines.join('\n'));
    const r = importInterval(rows, suggestMapping(rows[0]!, ['site_id', 'timestamp_iso', 'interval_minutes', 'energy_kwh', 'quality_flag', 'source']));
    expect(toHourly(r.data!.values, 15)).toEqual([1, 1]);
    const gap = parseCsv([lines[0], lines[1], lines[3]].join('\n'));
    expect(importInterval(gap, suggestMapping(gap[0]!, ['site_id', 'timestamp_iso', 'interval_minutes', 'energy_kwh', 'quality_flag', 'source'])).data).toBeNull();
  });
});
