import { simulatedBillOcr, simulatedPvgis } from '../../src/data/simulated';
import { extractionToBill } from '../../src/domain/ocr';
import { monthlyLoadFromBills } from '../../src/domain/survey';

const p = { lat: 10.8, lon: 106.7, tiltDeg: 10, azimuthDeg: 180, lossesPct: 14 };

describe('simulated PVGIS (DEMO, no network)', () => {
  it('runs the real parser and labels the result DEMO, never VERIFIED', async () => {
    const r = await simulatedPvgis(p, 'ok');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.yield.kind).toBe('pvgis');
    expect(r.yield.state).toBe('DEMO');
    expect(r.yield.monthlyKwhPerKwp).toHaveLength(12);
    expect(r.yield.datasetVersion).toMatch(/simulated/);
  });
  it('timeouts and server errors return a fallback message instead of throwing', async () => {
    const t = await simulatedPvgis(p, 'timeout');
    expect(t).toMatchObject({ ok: false });
    if (!t.ok) expect(t.message).toMatch(/timed out/);
    const e = await simulatedPvgis(p, 'server_error');
    if (!e.ok) expect(e.message).toMatch(/HTTP 503/);
  });
  it('still refuses invalid inputs before any call', async () => {
    expect(await simulatedPvgis({ ...p, lat: NaN }, 'ok')).toMatchObject({ ok: false });
  });
});

describe('simulated bill OCR needs human confirmation', () => {
  it('produces a low-confidence, unconfirmed bill that is excluded until confirmed', async () => {
    const r = await simulatedBillOcr({ name: 'bill.jpg', size: 12345 }, { start: '2026-11-01', end: '2026-11-28' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.confidence).toBeLessThan(0.6);
    const bill = extractionToBill('b1', r.value, 'T');
    expect(bill.confirmedBy).toBeNull();
    expect(monthlyLoadFromBills([bill]).load.billsCount).toBe(0);
    expect(monthlyLoadFromBills([{ ...bill, confirmedBy: 'u', confirmedAt: '2026-12-21T00:00:00Z' }]).load.billsCount).toBe(1);
  });
  it('rejects documents that are not bills and oversize files', async () => {
    expect(await simulatedBillOcr({ name: 'not-a-bill.png', size: 10 }, { start: '2026-11-01', end: '2026-11-28' })).toMatchObject({ ok: false });
    expect(await simulatedBillOcr({ name: 'big.pdf', size: 6 * 1024 * 1024 }, { start: '2026-11-01', end: '2026-11-28' })).toMatchObject({ ok: false });
  });
});
