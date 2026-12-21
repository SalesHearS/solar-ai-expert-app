import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, TextInput } from '../components';
import { fmtDateTime } from '../format';

export function ApprovalsPage() {
  const { service, session } = useApp();
  const { data, error, reload } = useAsync(() => service.listApprovals(), [service]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const mineKind = session.role === 'cfo' ? 'commercial' : session.role === 'engineer' ? 'technical' : null;
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('approvals.title')}</h1>
      <ErrorBox error={error ?? err} />
      <ul className="list card">
        {(data ?? []).sort((a, b) => b.requested_at.localeCompare(a.requested_at)).map((a) => (
          <li key={a.id}>
            <Link to={`/leads/${a.quote_id}`}><strong>{a.report_id}</strong></Link> <span className="badge">{a.kind}</span> <span className={`badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'err' : 'warn'}`}>{a.status}</span>
            <div className="muted">{fmtDateTime(a.requested_at)}{a.decision_note ? ` · ${a.decision_note}` : ''}</div>
            {a.status === 'pending' && mineKind === a.kind && (
              <div className="row">
                <TextInput label={t('approvals.note')} value={notes[a.id] ?? ''} onChange={(v) => setNotes({ ...notes, [a.id]: v })} />
                <button className="primary" onClick={() => run(() => service.decideApproval(a.id, a.kind as 'commercial' | 'technical', true, notes[a.id] ?? ''))}>{t('approvals.approve')}</button>
                <button className="danger" onClick={() => run(() => service.decideApproval(a.id, a.kind as 'commercial' | 'technical', false, notes[a.id] ?? ''))}>{t('approvals.reject')}</button>
              </div>
            )}
          </li>
        ))}
        {data && data.length === 0 && <li className="muted">{t('app.none')}</li>}
      </ul>
    </>
  );
}
