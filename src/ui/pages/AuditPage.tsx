import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox } from '../components';
import { fmtDateTime } from '../format';

export function AuditPage() {
  const { service } = useApp();
  const { data, error } = useAsync(() => service.listAudit(), [service]);
  return (
    <>
      <h1>{t('audit.title')}</h1>
      <ErrorBox error={error} />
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
