import { useState } from 'react';
import { t } from '../i18n';
import type { MessageKey } from '../i18n/en';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';
import { fmtDateTime } from './format';
import { PROVIDER_LABEL } from '../domain/docsync';
import type { DocSyncResult } from '../domain/server';

/** Lead documents filed to Google Drive / OneDrive (simulated adapters until real OAuth is configured). */
export function DocumentsCard({ leadId, onSynced }: { leadId: string; onSynced: () => void }) {
  const { service } = useApp();
  const recs = useAsync(() => service.listDocSync(leadId), [service, leadId]);
  const settings = useAsync(() => service.getStorageSettings(), [service]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [last, setLast] = useState<DocSyncResult | null>(null);
  const sync = async () => {
    setBusy(true); setErr(null);
    try { setLast(await service.syncDocuments(leadId)); recs.reload(); onSynced(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const s = settings.data;
  return (
    <div className="card">
      <h2>{t('docs.title')}</h2>
      <p className="muted">
        {s?.provider ? `${t('docs.target')}: ${PROVIDER_LABEL[s.provider]}${s.simulated ? ` ${t('docs.simulated')}` : ''} · ${s.root_folder_name}` : t('docs.noProvider')}
      </p>
      <ErrorBox error={err} />
      <button className="primary" disabled={busy} onClick={sync}>{busy ? t('app.loading') : t('docs.sync')}</button>
      {last && <p role="status">{t('docs.result', { uploaded: last.uploaded, already: last.alreadySynced, failed: last.failed, skipped: last.skipped })}</p>}
      {(recs.data ?? []).length > 0 && (
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>{t('docs.file')}</th><th>{t('docs.folder')}</th><th>{t('docs.status')}</th><th>{t('docs.when')}</th></tr></thead>
          <tbody>{(recs.data ?? []).map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{r.path.join(' / ')}</td>
              <td><span className={`badge ${r.status === 'synced' ? '' : 'warn'}`}>{t(`docs.state.${r.status}` as MessageKey)}</span>{r.last_error ? <span className="muted"> {r.last_error}</span> : null}</td>
              <td>{fmtDateTime(r.updated_at)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

/** Admin: choose the document storage provider. Only simulated adapters exist in this build. */
export function StorageSettingsCard() {
  const { service, session } = useApp();
  const cur = useAsync(() => service.getStorageSettings(), [service]);
  const [provider, setProvider] = useState<string | null>(null);
  const [root, setRoot] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  if (session.role !== 'admin' || !cur.data) return null;
  const p = provider ?? cur.data.provider ?? '';
  const r = root ?? cur.data.root_folder_name;
  const save = async () => {
    setErr(null); setSaved(false);
    try { await service.setStorageSettings({ provider: p === 'gdrive' || p === 'onedrive' ? p : null, root_folder_name: r }); setSaved(true); cur.reload(); } catch (e) { setErr(e); }
  };
  return (
    <section className="card">
      <h2>{t('docs.settingsTitle')}</h2>
      <p className="muted">{t('docs.settingsNote')}</p>
      <ErrorBox error={err} />
      <div className="row">
        <label>{t('docs.provider')}
          <select value={p} onChange={(e) => setProvider(e.target.value)}>
            <option value="">{t('docs.providerOff')}</option>
            <option value="gdrive">Google Drive {t('docs.simulated')}</option>
            <option value="onedrive">OneDrive {t('docs.simulated')}</option>
          </select>
        </label>
        <label>{t('docs.root')}
          <input value={r} onChange={(e) => setRoot(e.target.value)} />
        </label>
        <button className="primary" onClick={save}>{t('docs.save')}</button>
      </div>
      {saved && <p role="status">{t('docs.saved')}</p>}
    </section>
  );
}

/** CFO/admin: discount and margin thresholds above which quotes need the CFO. */
export function CommercialPolicyCard() {
  const { service, session } = useApp();
  const cur = useAsync(() => service.getCommercialPolicy(), [service]);
  const [disc, setDisc] = useState<string | null>(null);
  const [margin, setMargin] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  if (!['cfo', 'admin'].includes(session.role) || cur.loading) return null;
  const p = cur.data;
  const d = disc ?? (p ? String(p.max_discount_pct) : '');
  const m = margin ?? (p ? String(p.min_margin_pct) : '');
  const save = async () => {
    setErr(null); setSaved(false);
    try { await service.setCommercialPolicy({ max_discount_pct: Number(d), min_margin_pct: Number(m) }); setSaved(true); cur.reload(); } catch (e) { setErr(e); }
  };
  return (
    <section className="card">
      <h2>{t('policy.title')}</h2>
      <p className="muted">{t('policy.note')}</p>
      {!p && <p className="alert warn">{t('policy.none')}</p>}
      {p?.demo && <p className="alert warn">{t('policy.demo')}</p>}
      <ErrorBox error={err} />
      <div className="row">
        <label>{t('policy.maxDiscount')}<input inputMode="decimal" value={d} onChange={(e) => setDisc(e.target.value)} /></label>
        <label>{t('policy.minMargin')}<input inputMode="decimal" value={m} onChange={(e) => setMargin(e.target.value)} /></label>
        <button className="primary" onClick={save}>{t('policy.save')}</button>
      </div>
      {saved && <p role="status">{t('policy.saved')}</p>}
    </section>
  );
}
