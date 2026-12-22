import { t, type MessageKey } from '../i18n';
import { stateLabel, tx } from '../i18n/stored';
import { NumberInput, Select, TextInput, Issues } from './components';
import { packModules, validateRoofPlane, type RoofPlaneInput, type MeasurementSource, type ModuleSpec, type Rect, type YieldSource, annualSpecificYield } from '../engine';

const SOURCES: MeasurementSource[] = ['tape_measured', 'laser_measured', 'drawing', 'map_scaled', 'vision_unscaled', 'customer_stated', 'demo_fixture'];

function parsePoints(text: string) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [x, y] = l.split(',').map((v) => Number(v.trim())); return { x: x ?? NaN, y: y ?? NaN }; });
}

export function RoofPlaneEditor(p: {
  plane: RoofPlaneInput; module: ModuleSpec | undefined; yieldSource: YieldSource | undefined; onChange: (r: RoofPlaneInput) => void; onRemove: () => void;
  onYieldDemo: () => void; onYieldManual: (monthly: number[], note: string) => void; onYieldPvgis: (() => void) | null; pvgisLabel?: string | undefined;
}) {
  const r = p.plane;
  const set = (patch: Partial<RoofPlaneInput>) => p.onChange({ ...r, ...patch });
  const issues = validateRoofPlane(r);
  const pack = p.module && !issues.some((i) => i.severity === 'error')
    ? packModules(r.geometry, { moduleLengthM: p.module.lengthMm / 1000, moduleWidthM: p.module.widthMm / 1000, setbackM: r.setbackM, moduleGapM: 0.02, rowGapM: 0.3, obstacles: r.obstacles, corridors: r.corridors })
    : null;
  const rectList = (key: 'obstacles' | 'corridors', label: string) => (
    <div>
      <h4>{label}</h4>
      {r[key].map((o, i) => (
        <div className="row" key={i}>
          <TextInput label="Label" value={o.label} onChange={(v) => set({ [key]: r[key].map((x, k) => (k === i ? { ...x, label: v } : x)) })} />
          {(['x', 'y', 'w', 'h'] as const).map((f) => (
            <NumberInput key={f} label={`${f} (m)`} value={o[f]} onChange={(v) => set({ [key]: r[key].map((x, k) => (k === i ? { ...x, [f]: v ?? NaN } : x)) })} />
          ))}
          <button className="danger" onClick={() => set({ [key]: r[key].filter((_, k) => k !== i) })}>{t('app.remove')}</button>
        </div>
      ))}
      <button onClick={() => set({ [key]: [...r[key], { label: key === 'obstacles' ? 'Obstacle' : 'Path', x: 0, y: 0, w: 1, h: 1 } as Rect & { label: string }] })}>{key === 'obstacles' ? t('survey.roof.addObstacle') : t('survey.roof.addCorridor')}</button>
    </div>
  );
  const yieldKwh = p.yieldSource ? Math.round(annualSpecificYield(p.yieldSource)) : 0;
  return (
    <fieldset className="card">
      <legend>{r.label || r.id}</legend>
      <div className="grid2">
        <TextInput label={t('survey.roof.label')} value={r.label} onChange={(v) => set({ label: v })} />
        <Select label={t('survey.roof.shape')} value={r.geometry.kind} onChange={(k) => set({ geometry: k === 'rect' ? { kind: 'rect', lengthM: 10, widthM: 6 } : { kind: 'polygon', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }] } })} options={[{ value: 'rect', label: t('survey.roof.rect') }, { value: 'polygon', label: t('survey.roof.polygon') }]} />
        {r.geometry.kind === 'rect' ? (
          <>
            <NumberInput label={t('survey.roof.length')} required min={0} value={r.geometry.lengthM} onChange={(v) => set({ geometry: { kind: 'rect', lengthM: v ?? NaN, widthM: (r.geometry as { widthM: number }).widthM } })} />
            <NumberInput label={t('survey.roof.width')} required min={0} value={r.geometry.widthM} onChange={(v) => set({ geometry: { kind: 'rect', lengthM: (r.geometry as { lengthM: number }).lengthM, widthM: v ?? NaN } })} />
          </>
        ) : (
          <label className="field">{t('survey.roof.points')}<textarea defaultValue={r.geometry.points.map((q) => `${q.x},${q.y}`).join('\n')} onBlur={(e) => set({ geometry: { kind: 'polygon', points: parsePoints(e.target.value) } })} /></label>
        )}
        <NumberInput label={t('survey.roof.tilt')} required min={0} max={90} value={r.tiltDeg} onChange={(v) => set({ tiltDeg: v ?? NaN })} error={tx(issues.find((i) => i.code === 'TILT_OUT_OF_RANGE')?.message ?? '') || undefined} />
        <NumberInput label={t('survey.roof.azimuth')} required min={0} max={359} step={1} value={r.azimuthDeg} onChange={(v) => set({ azimuthDeg: v ?? NaN })} error={tx(issues.find((i) => i.code === 'AZIMUTH_OUT_OF_RANGE')?.message ?? '') || undefined} />
        <NumberInput label={t('survey.roof.height')} min={0} value={r.heightM ?? null} onChange={(v) => set({ heightM: v ?? undefined })} />
        <TextInput label={t('survey.roof.material')} value={r.material} onChange={(v) => set({ material: v })} />
        <NumberInput label={t('survey.roof.setback')} min={0} value={r.setbackM} onChange={(v) => set({ setbackM: v ?? 0 })} />
        <NumberInput label={t('survey.roof.shading')} min={0} max={99} value={Math.round(r.shadingLoss * 1000) / 10} onChange={(v) => set({ shadingLoss: (v ?? 0) / 100 })} />
        <Select label={t('survey.roof.source')} value={r.measurementSource} onChange={(v) => set({ measurementSource: v })} options={SOURCES.map((s) => ({ value: s, label: t(`survey.roof.src.${s}` as MessageKey) }))} />
        <NumberInput label={t('survey.roof.confidence')} min={0} max={100} value={Math.round(r.confidence * 100)} onChange={(v) => set({ confidence: (v ?? 0) / 100 })} />
      </div>
      <details><summary>{t('survey.roof.obstacles')} ({r.obstacles.length + r.corridors.length})</summary>
        <p className="muted">{t('survey.roof.obstacleFields')}</p>
        {rectList('obstacles', t('survey.roof.addObstacle'))}
        {rectList('corridors', t('survey.roof.addCorridor'))}
      </details>
      <Issues issues={issues} />
      {pack && p.module && <p className="alert info" role="status">{t('survey.roof.capacity', { count: pack.count, module: p.module.sku, orientation: pack.orientation, usable: pack.usableAreaM2, gross: pack.grossAreaM2 })}</p>}
      <h4>{t('survey.roof.yield')}</h4>
      {p.yieldSource ? <p><span className={`badge ${p.yieldSource.state === 'VERIFIED' ? 'ok' : 'warn'}`}>{t('survey.roof.yieldState', { state: stateLabel(p.yieldSource.state), kwh: yieldKwh })}</span> <span className="muted">{tx(p.yieldSource.note)}</span></p> : <p className="badge err">{t('survey.roof.noYield')}</p>}
      <div className="actions">
        <button onClick={p.onYieldDemo}>{t('survey.roof.yieldDemo')}</button>
        {p.onYieldPvgis && <button onClick={p.onYieldPvgis}>{p.pvgisLabel ?? t('survey.roof.yieldPvgis')}</button>}
      </div>
      <ManualYield onSave={p.onYieldManual} />
      <div className="actions"><button className="danger" onClick={p.onRemove}>{t('app.remove')}</button></div>
    </fieldset>
  );
}

function ManualYield({ onSave }: { onSave: (monthly: number[], note: string) => void }) {
  return (
    <details>
      <summary>{t('survey.roof.yieldManual')}</summary>
      <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const vals = String(fd.get('m')).split(',').map((v) => Number(v.trim())); const note = String(fd.get('n')).trim(); if (vals.length === 12 && vals.every((v) => v >= 0) && note.length >= 5) onSave(vals, note); }}>
        <label className="field">{t('survey.roof.yieldMonthly')}<input name="m" required /></label>
        <label className="field">{t('survey.roof.yieldSource')}<input name="n" required minLength={5} /></label>
        <button type="submit">{t('app.save')}</button>
      </form>
    </details>
  );
}
