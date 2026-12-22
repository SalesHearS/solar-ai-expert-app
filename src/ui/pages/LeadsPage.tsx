import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select } from '../components';
import { statusLabel } from '../format';
import { localDate } from '../../engine/time';
import { LEAD_STATUSES, type LeadStatus } from '../../domain/types';
import { normalizeAddress, normalizePhoneVN } from '../../domain/dedup';
import { ProjectImport } from '../ProjectImport';

const EXPORT_COLS = ['export.col.name', 'export.col.phone', 'export.col.email', 'export.col.address', 'export.col.contact', 'export.col.source', 'export.col.status', 'export.col.owner', 'export.col.quote', 'export.col.value', 'export.col.demo', 'export.col.next', 'export.col.created'] as const;

export function LeadsPage() {
  const { service } = useApp();
  const [exportErr, setExportErr] = useState<unknown>(null);
  const exportCsv = async () => {
    setExportErr(null);
    try {
      const csv = await service.exportPipelineCsv(EXPORT_COLS.map((k) => t(k)), statusLabel);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = `khach-hang-${localDate(new Date())}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setExportErr(e); }
  };
  const { data, error, loading, reload } = useAsync(() => service.listLeads(), [service]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<LeadStatus | 'all'>('all');
  const nq = normalizeAddress(q);
  const pq = normalizePhoneVN(q);
  const leads = (data ?? []).filter((l) => (status === 'all' || l.status === status) && (!q || normalizeAddress(`${l.customer_name} ${l.email} ${l.address}`).includes(nq) || (pq.length >= 3 && l.phone_normalized.includes(pq))));
  return (
    <>
      <div className="row" style={{ alignItems: 'center' }}>
        <h1>{t('leads.title')}</h1>
        <Link className="btn primary" to="/leads/new" style={{ flex: '0 0 auto' }}>{t('leads.new')}</Link>
        <button onClick={() => void exportCsv()} style={{ flex: '0 0 auto' }}>{t('leads.export')}</button>
      </div>
      <ErrorBox error={exportErr} />
      <ProjectImport onDone={reload} />
      <div className="card row">
        <label className="field" style={{ flex: '2 1 220px' }}>
          <span className="sr-only">{t('leads.search')}</span>
          <input type="search" placeholder={t('leads.search')} aria-label={t('leads.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Select label={t('leads.filterStatus')} value={status} onChange={setStatus} options={[{ value: 'all', label: t('leads.all') }, ...LEAD_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))]} />
      </div>
      <ErrorBox error={error} />
      {loading && <p>{t('app.loading')}</p>}
      {!loading && leads.length === 0 && <p className="muted">{t('leads.empty')}</p>}
      <ul className="list card" aria-label={t('leads.title')}>
        {leads.map((l) => (
          <li key={l.id}>
            <Link to={`/leads/${l.id}`}><strong>{l.customer_name}</strong></Link> <span className="badge">{statusLabel(l.status)}</span>
            {!l.consent?.given && <span className="badge warn" style={{ marginLeft: 4 }}>{t('leads.noConsent')}</span>}
            <div className="muted">{[l.phone, l.email, l.address].filter(Boolean).join(' · ')}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
