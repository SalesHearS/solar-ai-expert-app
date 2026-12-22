import { useState } from 'react';
import { getLocale, t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';
import { co2Avoided, portfolioEsg, type GridFactor } from '../domain/esg';
import type { Lead } from '../domain/types';
import type { QuoteHeader } from '../domain/server';

const n = (v: number, dp = 1) => v.toLocaleString(getLocale() === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: dp });

/** Data page: the grid emission factor behind every avoided-CO2 figure; an admin may update it when a newer one is published. */
export function GridFactorCard() {
  const { service, session } = useApp();
  const cur = useAsync(() => service.getGridFactor(), [service]);
  const [edit, setEdit] = useState<{ tCo2PerMWh: string; year: string; source: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const f = cur.data?.factor;
  return (
    <section className="card" aria-label={t('esg.factor.title')}>
      <h2>{t('esg.factor.title')}</h2>
      <ErrorBox error={err ?? cur.error} />
      {f && (
        <>
          <p><strong>{n(f.tCo2PerMWh, 4)} tCO₂/MWh</strong> ({t('esg.factor.year', { year: f.year })}) {cur.data!.set ? null : <span className="badge">{t('esg.factor.default')}</span>}</p>
          <p className="muted">{f.source}</p>
          <p className="muted">{t('esg.factor.note')}</p>
        </>
      )}
      {session.role === 'admin' && f && !edit && <button onClick={() => setEdit({ tCo2PerMWh: String(f.tCo2PerMWh), year: String(f.year), source: f.source })}>{t('esg.factor.edit')}</button>}
      {edit && (
        <form onSubmit={async (e) => {
          e.preventDefault(); setErr(null);
          try { await service.setGridFactor({ tCo2PerMWh: Number(edit.tCo2PerMWh), year: Number(edit.year), source: edit.source } as GridFactor); setEdit(null); cur.reload(); } catch (x) { setErr(x); }
        }}>
          <div className="grid2">
            <label className="field">{t('esg.factor.value')}<input inputMode="decimal" value={edit.tCo2PerMWh} onChange={(e) => setEdit({ ...edit, tCo2PerMWh: e.target.value })} /></label>
            <label className="field">{t('esg.factor.yearLabel')}<input inputMode="numeric" value={edit.year} onChange={(e) => setEdit({ ...edit, year: e.target.value })} /></label>
          </div>
          <label className="field">{t('esg.factor.source')}<input value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} /></label>
          <div className="actions"><button type="submit" className="primary">{t('esg.factor.save')}</button><button type="button" onClick={() => setEdit(null)}>{t('esg.cancel')}</button></div>
        </form>
      )}
    </section>
  );
}

/** Dashboard: clean-energy figures of the quoted and won projects (balanced option of each latest quote). */
export function EsgPortfolioCard({ leads, quotes }: { leads: Lead[]; quotes: Map<string, QuoteHeader> }) {
  const { service, mode } = useApp();
  const gf = useAsync(() => service.getGridFactor(), [service]);
  if (!gf.data) return null;
  // Real app: DEMO quotes never count. DEMO mode: everything is synthetic, so show it.
  const counts = (q: QuoteHeader) => mode === 'demo' || !q.demo;
  const withEsg = leads.flatMap((l) => { const q = quotes.get(l.id); return q?.latest_esg && counts(q) ? [{ ...q.latest_esg, won: l.status === 'won' }] : []; });
  const quotedNoData = leads.filter((l) => { const q = quotes.get(l.id); return q && !q.latest_esg && counts(q); }).length;
  const p = portfolioEsg(withEsg, gf.data.factor);
  const row = (k: string, x: typeof p.quoted) => <tr><td>{k}</td><td>{x.projects}</td><td>{n(x.kwp)}</td><td>{n(x.mwhPerYear)}</td><td>{n(x.tCo2PerYear)}</td></tr>;
  return (
    <div className="card" aria-label={t('esg.portfolio.title')}>
      <h2>{t('esg.portfolio.title')}</h2>
      <div className="scroll-x" tabIndex={0}>
        <table className="sens">
          <thead><tr><th /><th>{t('esg.portfolio.projects')}</th><th>kWp</th><th>{t('esg.portfolio.mwh')}</th><th>{t('esg.portfolio.co2')}</th></tr></thead>
          <tbody>{row(t('esg.portfolio.quoted'), p.quoted)}{row(t('esg.portfolio.won'), p.won)}</tbody>
        </table>
      </div>
      <p className="muted">{mode === 'demo' ? `${t('esg.portfolio.demo')} ` : ''}{t('esg.portfolio.note', { factor: n(gf.data.factor.tCo2PerMWh, 4), year: gf.data.factor.year })}{quotedNoData ? ` ${t('esg.portfolio.missing', { n: quotedNoData })}` : ''}</p>
    </div>
  );
}

/** Options step: avoided CO2 for one option at the current factor and finance period. */
export function Co2Line({ annualSelfKwh, factor, years, degradation }: { annualSelfKwh: number; factor: GridFactor | undefined; years: number; degradation: number }) {
  if (!factor) return null;
  const c = co2Avoided(annualSelfKwh, factor, years, degradation);
  if (!c) return null;
  return <><dt>{t('esg.option.co2')}</dt><dd>{t('esg.option.co2Value', { perYear: n(c.tPerYear), total: n(c.tOverYears, 0), years: c.years })}</dd></>;
}
