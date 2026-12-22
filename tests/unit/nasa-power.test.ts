import { fetchNasaPowerYield, planeIrradiation, yieldFromClimatology } from '../../src/domain/nasaPower';

const clim = { ghi: [5.08, 5.87, 6.16, 6.08, 5.31, 4.96, 4.92, 4.94, 4.85, 4.8, 4.78, 4.66], dif: Array(12).fill(2.2), t2m: Array(12).fill(27.5) };
const p = (tilt: number, az: number) => ({ lat: 10.8, lon: 106.7, tiltDeg: tilt, azimuthDeg: az, lossesPct: 14 });

describe('NASA POWER yield model', () => {
  it('a flat plane receives exactly the horizontal irradiation', () => {
    expect(planeIrradiation(10.8, 17, 5, 2, 0, 180)).toBeCloseTo(5, 1);
  });
  it('south beats north at 10.8°N for the year; east and west are close to each other', () => {
    const sum = (az: number) => yieldFromClimatology(clim, p(15, az), 'now').monthlyKwhPerKwp.reduce((a, v) => a + v, 0);
    expect(sum(180)).toBeGreaterThan(sum(0));
    expect(Math.abs(sum(90) - sum(270)) / sum(90)).toBeLessThan(0.01);
  });
  it('annual yield for a 10° south roof is in a plausible range and is marked as a model', () => {
    const y = yieldFromClimatology(clim, p(10, 180), 'now');
    const annual = y.monthlyKwhPerKwp.reduce((a, v) => a + v, 0);
    expect(annual).toBeGreaterThan(1200); expect(annual).toBeLessThan(1600);
    expect(y.state).toBe('UNVERIFIED'); expect(y.kind).toBe('nasa_power');
  });
  it('fetch: parses the API response; errors become messages, never throws', async () => {
    const body = { properties: { parameter: Object.fromEntries([['ALLSKY_SFC_SW_DWN', clim.ghi], ['ALLSKY_SFC_SW_DIFF', clim.dif], ['T2M', clim.t2m]].map(([k, v]) => [k, Object.fromEntries((v as number[]).map((x, i) => [['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][i], x]))])) } };
    const ok = await fetchNasaPowerYield(p(10, 180), { fetch: async () => ({ ok: true, status: 200, json: async () => body }), now: () => 'now' });
    expect(ok.ok).toBe(true);
    const bad = await fetchNasaPowerYield(p(10, 180), { fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }), now: () => 'now' });
    expect(bad).toEqual({ ok: false, message: 'NASA POWER HTTP 503.' });
  });
});
