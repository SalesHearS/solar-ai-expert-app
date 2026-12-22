import { useState } from 'react';
import { getLocale, t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, NumberInput } from './components';
import { vnd } from './format';
import { frameLevels, installEstimate, type InstallChoice, type InstallPriceDoc, type InstallTier } from '../domain/installPrices';
import type { Survey } from '../domain/survey';

const n = (v: number) => v.toLocaleString(getLocale() === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 2 });
const label = (l: InstallPriceDoc) => (getLocale() === 'vi' ? l.label_vi : l.label_en ?? l.label_vi);

function Terms({ l }: { l: Pick<InstallPriceDoc, 'basis' | 'vat' | 'vat_rate'> }) {
  return (
    <>
      <span className="badge">{t(`install.basis.${l.basis}`)}</span>{' '}
      <span className="badge">{l.vat === 'incl' && l.vat_rate !== null ? t('install.vat.inclRate', { pct: Math.round(l.vat_rate * 100) }) : t(`install.vat.${l.vat}`)}</span>
    </>
  );
}

function price(l: InstallPriceDoc): string {
  const unit = t(l.unit === 'vnd_per_kwp' ? 'install.unit.kwp' : 'install.unit.system');
  const body = l.amount !== null ? n(l.amount) : `${n(l.min!)} – ${n(l.max!)}`;
  return `${body} ${unit}${l.ref_kwp !== null ? ` · ${t('install.ref', { kwp: n(l.ref_kwp) })}` : ''}`;
}

/** Data page: the installation price list, as the company gave it; the CFO sets size bands and confirms. */
export function InstallPricesCard() {
  const { service, session } = useApp();
  const list = useAsync(() => service.listInstallPrices(), [service]);
  const lines = list.data ?? null;
  const [err, setErr] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); list.reload(); } catch (e) { setErr(e); } };
  const canLoad = ['cfo', 'admin'].includes(session.role);
  const groups = (['flush', 'frame', 'safety'] as const).map((g) => ({ g, items: (lines ?? []).filter((l) => l.group === g) })).filter((x) => x.items.length);
  return (
    <section className="card" aria-label={t('install.title')}>
      <h2>{t('install.title')}</h2>
      <p className="muted">{t('install.note')}</p>
      <ErrorBox error={err ?? list.error} />
      {lines !== null && !lines.length && <p className="muted">{t('install.empty')}</p>}
      {groups.map(({ g, items }) => (
        <div key={g}>
          <h3>{t(`install.group.${g}`)}</h3>
          <ul className="list">{items.map((l) => (
            <li key={l.id}>
              {l.level_vi && <div className="muted">{l.level_vi}</div>}
              <strong>{label(l)}</strong> <Terms l={l} /> {l.reviewed_by ? <span className="badge ok">{t('data.tariffs.reviewed')}</span> : <span className="badge warn">{t('data.tariffs.unreviewed')}</span>}
              <div>{price(l)}</div>
              {l.tiers && <div>{t('install.tiers.set')}: {l.tiers.map((x) => `${x.upToKwp === null ? t('install.tiers.above') : t('install.tiers.upTo', { kwp: n(x.upToKwp) })} ${n(x.vndPerKwp)}`).join(' · ')}</div>}
              {l.note && <div className="muted">{l.note}</div>}
              <div className="muted">{l.source}{l.reviewed_by ? ` · ${t('data.tariffs.reviewedBy', { who: l.reviewed_by })}` : ''}</div>
              {session.role === 'cfo' && l.amount === null && <TiersEditor key={l.updated_at} line={l} onSave={(tiers) => run(() => service.setInstallTiers(l.id, tiers))} />}
              {session.role === 'cfo' && !l.reviewed_by && <button onClick={() => run(() => service.reviewInstallPrice(l.id))}>{t('install.confirm')}</button>}
            </li>
          ))}</ul>
        </div>
      ))}
      {canLoad && (
        <label className="field">{t('install.import')}<input type="file" accept=".json,application/json" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          e.target.value = '';
          await run(async () => { let data: unknown; try { data = JSON.parse(await f.text()); } catch { throw new Error(t('install.import.bad')); } const r = await service.importInstallPrices(data); setNote(t('install.import.done', { added: r.added, updated: r.updated, kept: r.kept })); });
        }} /></label>
      )}
      {note && <p className="alert info" role="status">{note}</p>}
    </section>
  );
}

function TiersEditor({ line, onSave }: { line: InstallPriceDoc; onSave: (tiers: InstallTier[]) => void }) {
  const [rows, setRows] = useState<InstallTier[]>(() => line.tiers ?? [{ upToKwp: null, vndPerKwp: line.max ?? 0 }]);
  const set = (i: number, p: Partial<InstallTier>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <details>
      <summary>{t('install.tiers.edit')}</summary>
      <p className="muted">{t('install.tiers.hint', { min: n(line.min ?? 0), max: n(line.max ?? 0) })}</p>
      {rows.map((r, i) => (
        <div className="row" key={i}>
          {i < rows.length - 1 ? <NumberInput label={t('install.tiers.upToKwp')} min={0} step={0.1} value={r.upToKwp} onChange={(v) => set(i, { upToKwp: v })} /> : <span className="muted">{t('install.tiers.above')}</span>}
          <NumberInput label={t('install.tiers.price')} min={0} step={1000} value={r.vndPerKwp} onChange={(v) => set(i, { vndPerKwp: v ?? NaN })} />
        </div>
      ))}
      <div className="actions">
        <button onClick={() => setRows([...rows.slice(0, -1), { upToKwp: null, vndPerKwp: rows[rows.length - 1]!.vndPerKwp }, rows[rows.length - 1]!])}>{t('install.tiers.add')}</button>
        <button className="primary" onClick={() => onSave(rows)}>{t('install.tiers.save')}</button>
      </div>
    </details>
  );
}

const DEFAULT_CHOICE: InstallChoice = { mount: 'flush', frameLevel: null, safety: false };

/** Options step: how the panels are mounted, which frame offer, and the raised-frame / high-wind option. */
export function InstallChoicePanel({ s, update, lines }: { s: Survey; update: (p: Partial<Survey>) => void; lines: InstallPriceDoc[] }) {
  if (!lines.length) return null;
  const c = s.install ?? DEFAULT_CHOICE;
  const levels = frameLevels(lines);
  const hasSafety = lines.some((l) => l.group === 'safety');
  const set = (p: Partial<InstallChoice>) => update({ install: { ...c, ...p } });
  return (
    <fieldset className="card">
      <legend>{t('install.choice')}</legend>
      <label className="check"><input type="radio" name="mount" checked={c.mount === 'flush'} onChange={() => set({ mount: 'flush', frameLevel: null })} /> {t('install.group.flush')}</label>
      {levels.length > 0 && <label className="check"><input type="radio" name="mount" checked={c.mount === 'frame'} onChange={() => set({ mount: 'frame', frameLevel: c.frameLevel ?? levels[0]!.level })} /> {t('install.group.frame')}</label>}
      {c.mount === 'frame' && levels.map((lv) => (
        <label key={lv.level} className="check indent"><input type="radio" name="frameLevel" checked={c.frameLevel === lv.level} onChange={() => set({ frameLevel: lv.level })} /> {lv.label}</label>
      ))}
      {hasSafety && <label className="check"><input type="checkbox" checked={c.safety} onChange={(e) => set({ safety: e.target.checked })} /> {t('install.group.safety')}</label>}
    </fieldset>
  );
}

/** Inside one option card: what the chosen installation lines come to for that system size. Internal figures. */
export function InstallEstimateList({ lines, choice, kwp }: { lines: InstallPriceDoc[]; choice: InstallChoice | null | undefined; kwp: number }) {
  if (!lines.length) return null;
  const rows = installEstimate(lines, choice ?? DEFAULT_CHOICE, kwp);
  if (!rows.length) return null;
  return (
    <div className="install-est">
      <strong>{t('install.estimate')}</strong>
      <ul>{rows.map((r) => (
        <li key={r.id}>
          {r.label}: {r.amountVnd !== null ? vnd(r.amountVnd) : r.rangeVnd ? `${vnd(r.rangeVnd[0])} – ${vnd(r.rangeVnd[1])}` : '—'} <Terms l={{ basis: r.basis, vat: r.vat, vat_rate: r.vatRate }} /> {!r.reviewed && <span className="badge warn">{t('data.tariffs.unreviewed')}</span>}
          {r.note && <div className="muted">{t(`install.est.${r.note.code}`, { kwp: r.note.refKwp === null ? '' : n(r.note.refKwp) })}</div>}
        </li>
      ))}</ul>
      <p className="muted">{t('install.estimate.hint')}</p>
    </div>
  );
}
