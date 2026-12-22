// Builds a cached PVGIS grid for Vietnam so the free (Spark) app, which has no server, can still use real
// PVGIS yields. Run by .github/workflows/pvgis-grid.yml (GitHub runners can reach PVGIS); never in the browser.
// Same request as src/domain/pvgis.ts: PVcalc v5.3, peakpower 1, loss 14 %, mountingplace building.
// Output: { meta, lats, lons, tilts, aspects, points: { "lat,lon": [[12 × E_m ×10] per tilt×aspect] } }
import { writeFileSync } from 'node:fs';
const BASE = 'https://re.jrc.ec.europa.eu/api/v5_3/PVcalc';
const LOSS = 14;
const lats = []; for (let v = 8.5; v <= 23.5 + 1e-9; v += 0.5) lats.push(+v.toFixed(1));
const lons = []; for (let v = 102; v <= 110 + 1e-9; v += 0.5) lons.push(+v.toFixed(1));
const tilts = [0, 5, 10, 15, 20, 25, 30, 40];
const aspects = [-180, -135, -90, -45, 0, 45, 90, 135]; // PVGIS: 0 = south, -90 = east, 90 = west
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dataset = null;
async function pv(lat, lon, angle, aspect) {
  const q = new URLSearchParams({ lat: String(lat), lon: String(lon), peakpower: '1', loss: String(LOSS), angle: String(angle), aspect: String(aspect), mountingplace: 'building', outputformat: 'json' });
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${BASE}?${q}`, { signal: AbortSignal.timeout(30000) }).catch((e) => { if (attempt === 0) console.log(`network error ${lat},${lon}: ${e.message}`); return null; });
    if (res && res.status === 200) {
      const j = await res.json();
      const rows = j?.outputs?.monthly?.fixed;
      if (!Array.isArray(rows) || rows.length !== 12) throw new Error(`bad response ${lat},${lon}`);
      const md = j.inputs?.meteo_data;
      if (md?.radiation_db && !dataset) dataset = `${md.radiation_db}${md.year_min ? ` ${md.year_min}-${md.year_max}` : ''}`;
      return rows.sort((a, b) => a.month - b.month).map((r) => Math.round(r.E_m * 10));
    }
    const body = res ? (await res.text().catch(() => '')).slice(0, 160) : 'no response';
    if (res && res.status >= 400 && res.status < 500 && res.status !== 429) return null; // sea / outside the database
    if (attempt === 0) console.log(`retry ${lat},${lon},${angle},${aspect}: ${res ? res.status : 'network'} ${body}`);
    await sleep(1000 * 2 ** attempt);
  }
  throw new Error(`PVGIS failed repeatedly at ${lat},${lon},${angle},${aspect}`);
}
const points = {};
const check = await fetch(`${BASE}?lat=10.8&lon=106.7&peakpower=1&loss=14&angle=10&aspect=0&outputformat=json`, { signal: AbortSignal.timeout(30000) }).catch((e) => ({ status: 'network', text: async () => e.message }));
console.log(`check HCMC: ${check.status} ${(await check.text()).slice(0, 200)}`);
const cells = lats.flatMap((la) => lons.map((lo) => [la, lo]));
let i = 0;
async function worker() {
  while (i < cells.length) {
    const [la, lo] = cells[i++];
    const probe = await pv(la, lo, 10, 0);
    if (!probe) continue;
    const series = [];
    for (const t of tilts) for (const a of aspects) { series.push(t === 10 && a === 0 ? probe : await pv(la, lo, t, a)); await sleep(60); }
    if (series.some((s) => !s)) continue;
    points[`${la},${lo}`] = series;
    console.log(`ok ${la},${lo} (${Object.keys(points).length})`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
const out = { meta: { source: 'PVGIS PVcalc API v5.3 (European Commission JRC)', dataset, lossPct: LOSS, mounting: 'building', peakpowerKw: 1, units: 'kWh/kWp per month ×10', builtAt: new Date().toISOString(), gridStepDeg: 0.5 }, tilts, aspects, points };
writeFileSync('pvgis-grid-vn.json', JSON.stringify(out));
console.log(`points: ${Object.keys(points).length}, dataset: ${dataset}`);
