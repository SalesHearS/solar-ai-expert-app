import { useState } from 'react';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { fmtDateTime } from '../format';

export function AuditPage() {
  const { service, mode } = useApp();
  const { data, error } = useAsync(() => service.listAudit(), [service]);
  const outbox = useAsync(() => service.listOutbox(), [service]);
  const [err, setErr] = useState<unknown>(null);
  const [res, setRes] = useState<string | null>(null);
  const deliver = async () => { setErr(null); try { const r = await service.dispatchOutbox(); setRes(t('outbox.result', { sent: r.sent, retried: r.retried, failed: r.failed, skipped: r.skipped })); outbox.reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('audit.title')}</h1>
      <ErrorBox error={error ?? outbox.error ?? err} />
      <div className="card">
        <h2>{t('outbox.title')}</h2>
        <p className="muted">{mode === 'demo' ? t('outbox.demoNote') : t('outbox.liveNote')}</p>
        <div className="actions"><button onClick={() => void deliver()}>{t('outbox.deliver')}</button>{res && <span className="muted" role="status">{res}</span>}</div>
        <div className="table-wrap" tabIndex={0}>
          <table>
            <thead><tr><th>{t('outbox.time')}</th><th>{t('outbox.channel')}</th><th>{t('outbox.destination')}</th><th>{t('outbox.message')}</th><th>{t('outbox.status')}</th></tr></thead>
            <tbody>
              {(outbox.data ?? []).slice(0, 50).map((m) => <tr key={m.id}><td>{fmtDateTime(m.created_at)}</td><td>{m.channel}{m.simulated ? ' (simulated)' : ''}</td><td>{m.destination}</td><td>{m.text}</td><td>{m.status}{m.last_error ? `: ${m.last_error}` : ''}</td></tr>)}
            </tbody>
          </table>
          {outbox.data && outbox.data.length === 0 && <p className="muted">{t('app.none')}</p>}
        </div>
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Reason</th></tr></thead>
          <tbody>
            {(data ?? []).map((e) => <tr key={e.id}><td>{fmtDateTime(e.at)}</td><td>{e.actor_uid}</td><td>{e.action}</td><td>{e.entity}/{e.entity_id.slice(0, 24)}</td><td>{e.reason ?? ''}</td></tr>)}
          </tbody>
        </table>
        {data && data.length === 0 && <p className="muted">{t('audit.empty')}</p>}
      </div>
    </>
  );
}
