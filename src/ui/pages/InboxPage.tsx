import { useState } from 'react';
import { tx } from '../../i18n/stored';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { TodayCard } from '../WorkflowCards';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { fmtDateTime } from '../format';
import type { DueBuckets } from '../../domain/crm';

function Buckets<T extends { id: string }>({ b, render }: { b: DueBuckets<T>; render: (x: T) => React.ReactNode }) {
  const groups: Array<[keyof DueBuckets<T>, string]> = [['overdue', t('inbox.overdue')], ['today', t('inbox.today')], ['next7', t('inbox.next7')], ['later', t('inbox.later')]];
  const any = groups.some(([k]) => b[k].length);
  if (!any) return <p className="muted">{t('app.none')}</p>;
  return (
    <>
      {groups.filter(([k]) => b[k].length).map(([k, label]) => (
        <div key={k}>
          <h3>{label} <span className={`badge${k === 'overdue' ? ' err' : ''}`}>{b[k].length}</span></h3>
          <ul className="list">{b[k].map((x) => <li key={x.id}>{render(x)}</li>)}</ul>
        </div>
      ))}
    </>
  );
}

/** "What needs me": my tasks, my follow-ups, tasks waiting for my review, and notifications (mentions, assignments). */
export function InboxPage() {
  const { service } = useApp();
  const inbox = useAsync(() => service.inbox(), [service]);
  const [err, setErr] = useState<unknown>(null);
  const d = inbox.data;
  const read = async (id: string) => { setErr(null); try { await service.markNotificationRead(id); inbox.reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('inbox.title')}</h1>
      <TodayCard />
      <ErrorBox error={inbox.error ?? err} />
      {d && (
        <>
          <section className="card" aria-label={t('inbox.notifications')}>
            <h2>{t('inbox.notifications')} {d.unread > 0 && <span className="badge err">{t('inbox.unread', { n: d.unread })}</span>}</h2>
            <ul className="list">
              {d.notifications.slice(0, 30).map((n) => (
                <li key={n.id} className={n.read_at ? 'muted' : ''}>
                  <strong>{n.title ? tx(n.title) : t('inbox.followupDue')}</strong> <span className="muted">{fmtDateTime(n.created_at)}</span>
                  {n.body && <div>{tx(n.body)}</div>}
                  <div className="actions">
                    {n.lead_id && <Link to={`/leads/${n.lead_id}`}>{t('inbox.openLead')}</Link>}
                    {n.task_id && <Link to="/tasks">{t('inbox.openTasks')}</Link>}
                    {!n.read_at && <button onClick={() => void read(n.id)}>{t('inbox.markRead')}</button>}
                  </div>
                </li>
              ))}
              {d.notifications.length === 0 && <li className="muted">{t('app.none')}</li>}
            </ul>
          </section>
          <section className="card" aria-label={t('inbox.myTasks')}>
            <h2>{t('inbox.myTasks')}</h2>
            <Buckets b={d.tasks} render={(tk) => <><strong>{tk.title}</strong> <span className="badge">{t(`tasks.status.${tk.status}`)}</span> <span className="badge">{t(`tasks.priority.${tk.priority}`)}</span> <span className="muted">{tk.due_local_date}</span> {tk.lead_id && <Link to={`/leads/${tk.lead_id}`}>{t('inbox.openLead')}</Link>}</>} />
          </section>
          {d.awaitingMyReview.length > 0 && (
            <section className="card" aria-label={t('inbox.review')}>
              <h2>{t('inbox.review')} <span className="badge warn">{d.awaitingMyReview.length}</span></h2>
              <ul className="list">{d.awaitingMyReview.map((tk) => <li key={tk.id}><strong>{tk.title}</strong> · <Link to="/tasks">{t('inbox.openTasks')}</Link></li>)}</ul>
            </section>
          )}
          <section className="card" aria-label={t('inbox.myFollowups')}>
            <h2>{t('inbox.myFollowups')}</h2>
            <Buckets b={d.followups} render={(f) => <><Link to={`/leads/${f.lead_id}`}><strong>{f.lead_name}</strong></Link> <span className="muted">{f.due_local_date}{f.note ? ` · ${tx(f.note)}` : ''}</span></>} />
          </section>
        </>
      )}
    </>
  );
}
