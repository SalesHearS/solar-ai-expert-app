import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { statusLabel, vnd, vndCompact } from '../format';
import { computeKpis, kpisByRep } from '../../domain/crm';
import { seedSamplePipeline } from '../../data/demoSeed';
import { MoveWorkCard } from '../MoveWorkCard';
import { TeamCard } from '../WorkflowCards';
import { EsgPortfolioCard } from '../EsgCards';
import { SetupChecklist } from '../SetupChecklist';

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/** KPI dashboard: the user's own numbers, plus a per-rep table for managers and the CFO. */
export function DashboardPage() {
  const { service, session, mode } = useApp();
  const data = useAsync(() => service.crmData(), [service]);
  const seeded = useAsync(() => service.store.get(`tenants/${service.session.tenantId}/settings/sample_pipeline`).catch(() => null), [service, data.data]);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const now = new Date().toISOString();
  const k = useMemo(() => (data.data ? computeKpis(data.data.leads, data.data.quotes, data.data.followups, data.data.tasks, now) : null), [data.data, now]);
  const reps = useMemo(() => (data.data && ['manager', 'admin', 'cfo'].includes(session.role) ? kpisByRep(data.data.members, data.data.leads, data.data.quotes, data.data.followups, data.data.tasks, now) : []), [data.data, session.role, now]);
  const [teamKey, setTeamKey] = useState(0);
  const loadSamples = async () => { setBusy(true); setErr(null); try { await seedSamplePipeline(service.store, () => new Date().toISOString()); data.reload(); setTeamKey((k) => k + 1); } catch (e) { setErr(e); } finally { setBusy(false); } };
  const maxReached = Math.max(1, ...(k?.funnel.map((f) => f.reached) ?? [1]));
  return (
    <>
      <h1>{t('dash.title')}</h1>
      <ErrorBox error={data.error ?? err} />
      <SetupChecklist />
      {mode === 'demo' && ['manager', 'admin'].includes(session.role) && !seeded.data && !seeded.loading && (
        <div className="card">
          <p className="muted">{t('dash.samplesIntro')}</p>
          <button onClick={() => void loadSamples()} disabled={busy}>{busy ? t('app.loading') : t('dash.loadSamples')}</button>
        </div>
      )}
      {k && (
        <>
          <div className="tiles">
            <div className="tile card"><span className="muted">{t('dash.openLeads')}</span><strong>{k.open}</strong><span className="muted">{t('dash.ofTotal', { n: k.leads })}</span></div>
            <div className="tile card"><span className="muted">{t('dash.quotedValue')}</span><strong title={vnd(k.quotedValueVnd)}>{vndCompact(k.quotedValueVnd)}</strong><span className="muted">{t('dash.quotedLeads', { n: k.quotedLeads })}</span></div>
            <div className="tile card"><span className="muted">{t('dash.openPipeline')}</span><strong title={vnd(k.openPipelineValueVnd)}>{vndCompact(k.openPipelineValueVnd)}</strong></div>
            <div className="tile card"><span className="muted">{t('dash.winRate')}</span><strong>{pct(k.winRatePct)}</strong><span className="muted">{t('dash.wonLost', { won: k.won, lost: k.lost })}</span></div>
            <div className={`tile card${k.overdueFollowups ? ' warn' : ''}`}><span className="muted">{t('dash.followupsOverdue')}</span><strong>{k.overdueFollowups}</strong><span className="muted">{t('dash.dueToday', { n: k.dueTodayFollowups })}</span></div>
            <div className={`tile card${k.overdueTasks ? ' warn' : ''}`}><span className="muted">{t('dash.tasksOverdue')}</span><strong>{k.overdueTasks}</strong></div>
          </div>
          <div className="card">
            <h2>{t('dash.funnel')}</h2>
            <table className="sens funnel">
              <thead><tr><th>{t('dash.stage')}</th><th>{t('dash.reached')}</th><th>{t('dash.share')}</th><th>{t('dash.fromPrevious')}</th></tr></thead>
              <tbody>
                {k.funnel.map((f, i) => (
                  <tr key={f.stage}>
                    <td>{statusLabel(f.stage)}<div className="bar" style={{ width: `${(f.reached / maxReached) * 100}%` }} aria-hidden="true" /></td>
                    <td>{f.reached}</td><td>{pct(f.pct)}</td><td>{i === 0 ? '—' : pct(k.stageConversion[i - 1]!.pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">{t('dash.funnelNote')}</p>
          </div>
        </>
      )}
      {data.data && <EsgPortfolioCard leads={data.data.leads} quotes={data.data.quotes} />}
      {reps.length > 0 && (
        <div className="card">
          <h2>{t('dash.byRep')}</h2>
          <div className="scroll-x" tabIndex={0}>
            <table className="sens">
              <thead><tr><th>{t('dash.rep')}</th><th>{t('dash.leads')}</th><th>{t('dash.open')}</th><th>{t('dash.quotedValue')}</th><th>{t('dash.winRate')}</th><th>{t('dash.followupsOverdue')}</th><th>{t('dash.tasksOverdue')}</th></tr></thead>
              <tbody>
                {reps.map((r) => <tr key={r.uid}><td>{r.name}</td><td>{r.kpis.leads}</td><td>{r.kpis.open}</td><td>{vnd(r.kpis.quotedValueVnd)}</td><td>{pct(r.kpis.winRatePct)}</td><td>{r.kpis.overdueFollowups}</td><td>{r.kpis.overdueTasks}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <TeamCard refreshKey={teamKey} />
      <MoveWorkCard onDone={() => data.reload()} />
    </>
  );
}
