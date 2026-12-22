import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import type { MessageKey } from '../i18n/en';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';
import { tomorrow, type NextAction } from '../domain/actions';

/** The rep's to-do list for today, built from the CRM: one most-urgent action per open lead, each one tap away. */
export function TodayCard() {
  const { service } = useApp();
  const acts = useAsync(() => service.myNextActions(), [service]);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); setErr(null); try { await fn(); acts.reload(); } catch (e) { setErr(e); } finally { setBusy(null); } };
  const list = acts.data ?? [];
  const label = (a: NextAction) => t(`today.kind.${a.kind}` as MessageKey, { date: a.due_local_date ?? '', days: a.days_idle ?? 0 });
  return (
    <section className="card">
      <h2>{t('today.title', { n: list.length })}</h2>
      <p className="muted">{t('today.note')}</p>
      <ErrorBox error={err} />
      {list.length === 0 && !acts.loading && <p>{t('today.clear')}</p>}
      <ul className="list">
        {list.slice(0, 12).map((a) => (
          <li key={a.lead_id}>
            <Link to={`/leads/${a.lead_id}`}><strong>{a.lead_name}</strong></Link> <span className={`badge ${a.kind === 'followup_overdue' ? 'err' : a.kind.includes('no_next') ? 'warn' : ''}`}>{label(a)}</span>
            <div className="actions">
              {(a.kind === 'no_next_step' || a.kind === 'quoted_no_next_step') && (
                <button className="primary" disabled={busy === a.lead_id} onClick={() => run(a.lead_id, () => service.scheduleFollowup(a.lead_id, { kind: 'routine', offsetDays: 3 }, t('today.quickNote')))}>{t('today.book3')}</button>
              )}
              {(a.kind === 'followup_overdue' || a.kind === 'followup_today') && a.followup_id && (
                <button className="primary" disabled={busy === a.lead_id} onClick={() => run(a.lead_id, async () => { await service.completeFollowup(a.lead_id, a.followup_id!, t('today.calledNote')); await service.scheduleFollowup(a.lead_id, { kind: 'routine', offsetDays: 3 }, t('today.quickNote')); })}>{t('today.calledBook3')}</button>
              )}
              {a.kind === 'followup_overdue' && a.followup_id && (
                <button disabled={busy === a.lead_id} onClick={() => run(a.lead_id, () => service.snoozeFollowup(a.lead_id, a.followup_id!, tomorrow(new Date().toISOString())))}>{t('today.toTomorrow')}</button>
              )}
              <Link className="btn" to={`/leads/${a.lead_id}`}>{t('today.open')}</Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Team lead (CSMO / manager) view: which reps need help first, with a one-tap nudge that creates the follow-up task. */
export function TeamCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { service, session } = useApp();
  const rows = useAsync(() => (['manager', 'admin', 'cfo'].includes(session.role) ? service.teamAttention() : Promise.resolve([])), [service, refreshKey]);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!['manager', 'admin', 'cfo'].includes(session.role)) return null;
  const canNudge = ['manager', 'admin'].includes(session.role);
  const nudge = async (uid: string, name: string) => {
    setErr(null); setMsg(null);
    try { const tk = await service.nudgeRep(uid); setMsg(tk ? t('team.nudged', { name, n: tk.checklist.length }) : t('team.nothing', { name })); rows.reload(); } catch (e) { setErr(e); }
  };
  return (
    <div className="card">
      <h2>{t('team.title')}</h2>
      <p className="muted">{t('team.note')}</p>
      <ErrorBox error={err} />
      {msg && <p className="alert ok" role="status">{msg}</p>}
      <div className="table-wrap" tabIndex={0}><table>
        <thead><tr><th>{t('dash.rep')}</th><th>{t('team.open')}</th><th>{t('team.overdueFu')}</th><th>{t('team.noNext')}</th><th>{t('team.stale')}</th><th>{t('team.overdueTasks')}</th>{canNudge && <th />}</tr></thead>
        <tbody>{(rows.data ?? []).map((r) => (
          <tr key={r.uid}>
            <td>{r.name}</td><td>{r.open_leads}</td><td>{r.overdue_followups}</td><td>{r.no_next_step}</td><td>{r.stale}</td><td>{r.overdue_tasks}</td>
            {canNudge && <td>{r.score > 0 && <button onClick={() => nudge(r.uid, r.name)}>{t('team.nudge')}</button>}</td>}
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
