import { useState } from 'react';
import { tx } from '../../i18n/stored';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { fmtDateTime } from '../format';
import { localDate } from '../../engine/time';

export function FollowupsPage() {
  const { service, mode } = useApp();
  const agenda = useAsync(() => service.listAllMyFollowups(), [service]);
  const notes = useAsync(() => service.listNotifications(), [service]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const today = localDate(new Date());
  const scheduled = (agenda.data ?? []).filter((f) => f.status === 'scheduled');
  return (
    <>
      <h1>{t('followup.agenda')}</h1>
      <ErrorBox error={agenda.error ?? err} />
      <ul className="list card">
        {scheduled.map((f) => (
          <li key={f.id}>
            <Link to={`/leads/${f.lead_id}`}><strong>{f.lead_name}</strong></Link>{' '}
            {f.due_local_date < today && <span className="badge err">{t('followup.overdue')}</span>}
            <div className="muted">{t('followup.due', { date: f.due_local_date })} · {t(`followup.kind.${f.kind}`)}{f.offset_days ? ` +${f.offset_days}d` : ''}{f.note ? ` · ${tx(f.note)}` : ''}</div>
          </li>
        ))}
        {agenda.data && scheduled.length === 0 && <li className="muted">{t('app.none')}</li>}
      </ul>
      <div className="card">
        <h2>{t('followup.notifications')}</h2>
        {mode === 'demo' && (
          <button onClick={async () => { setErr(null); try { const r = await service.runReminders(); setMsg(t('followup.runResult', { notified: r.notified, skipped: r.skippedAlreadySent, suppressed: r.suppressed })); notes.reload(); agenda.reload(); } catch (e) { setErr(e); } }}>{t('followup.runReminders')}</button>
        )}
        {msg && <p role="status" className="alert info">{msg}</p>}
        <ul className="list">
          {(notes.data ?? []).map((n) => <li key={n.id}><Link to={`/leads/${n.lead_id}`}>{fmtDateTime(n.created_at)}</Link> <span className="muted">{n.id}</span></li>)}
        </ul>
      </div>
    </>
  );
}
