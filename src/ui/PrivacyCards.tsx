import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, NumberInput, TextInput } from './components';
import { fmtDateTime } from './format';
import type { Lead } from '../domain/types';

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Lead page: the customer's rights over their personal data (access, erasure). */
export function LeadPrivacyCard({ lead, onDone }: { lead: Lead; onDone: () => void }) {
  const { service, session } = useApp();
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!['manager', 'admin'].includes(session.role)) return null;
  return (
    <div className="card" aria-label={t('privacy.lead.title')}>
      <h2>{t('privacy.lead.title')}</h2>
      <ErrorBox error={err} />
      {lead.erased && <p className="alert info">{t('privacy.lead.erased', { at: fmtDateTime(lead.erased.at), reason: lead.erased.reason })}</p>}
      <p className="muted">{t('privacy.lead.hint')}</p>
      <button onClick={async () => { setErr(null); try { download(`customer-data-${lead.id.slice(0, 8)}.json`, await service.exportCustomerData(lead.id)); setMsg(t('privacy.lead.exported')); } catch (e) { setErr(e); } }}>{t('privacy.lead.export')}</button>
      {session.role === 'admin' && !lead.erased && (
        <details>
          <summary>{t('privacy.lead.eraseTitle')}</summary>
          <p className="muted">{t('privacy.lead.eraseHint')}</p>
          <TextInput label={t('privacy.lead.reason')} value={reason} onChange={setReason} hint={t('privacy.lead.reasonHint')} />
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> {t('privacy.lead.sure')}</label>
          <button className="danger" disabled={!sure || reason.trim().length < 5} onClick={async () => { setErr(null); try { await service.eraseCustomerData(lead.id, reason); setMsg(t('privacy.lead.done')); onDone(); } catch (e) { setErr(e); } }}>{t('privacy.lead.erase')}</button>
        </details>
      )}
      {msg && <p className="alert ok" role="status">{msg}</p>}
    </div>
  );
}

/** Data page: how long closed customers' personal data is kept, and which ones are past that period. */
export function RetentionCard() {
  const { service, session } = useApp();
  const cfg = useAsync(() => service.getPrivacySettings(), [service]);
  const due = useAsync(() => service.leadsPastRetention(), [service, cfg.data]);
  const [months, setMonths] = useState<number | null>(null);
  const [err, setErr] = useState<unknown>(null);
  if (!['manager', 'admin'].includes(session.role)) return null;
  const cur = cfg.data?.retention_months ?? null;
  return (
    <section className="card" aria-label={t('privacy.retention.title')}>
      <h2>{t('privacy.retention.title')}</h2>
      <ErrorBox error={err ?? cfg.error ?? due.error} />
      <p className="muted">{t('privacy.retention.hint')}</p>
      <p>{cur === null ? <span className="badge warn">{t('privacy.retention.unset')}</span> : t('privacy.retention.current', { n: cur })}</p>
      {session.role === 'admin' && (
        <div className="row">
          <NumberInput label={t('privacy.retention.months')} min={6} max={120} step={1} value={months ?? cur} onChange={setMonths} />
          <button disabled={months === null} onClick={async () => { setErr(null); try { await service.setRetentionMonths(months ?? 0); setMonths(null); cfg.reload(); } catch (e) { setErr(e); } }}>{t('privacy.retention.save')}</button>
        </div>
      )}
      {cur !== null && (due.data?.length ? (
        <>
          <p>{t('privacy.retention.due', { n: due.data.length })}</p>
          <ul className="list">{due.data.map((l) => <li key={l.id}><Link to={`/leads/${l.id}`}>{l.customer_name}</Link> <span className="muted">{fmtDateTime(l.updated_at)}</span></li>)}</ul>
        </>
      ) : <p className="muted">{t('privacy.retention.none')}</p>)}
    </section>
  );
}
