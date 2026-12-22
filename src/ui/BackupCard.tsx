import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { ErrorBox } from './components';

/** Data page (admin): download a full JSON copy of the company's data. */
export function BackupCard() {
  const { service, session } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);
  if (session.role !== 'admin') return null;
  return (
    <section className="card" aria-label={t('backup.title')}>
      <h2>{t('backup.title')}</h2>
      <p className="muted">{t('backup.hint')}</p>
      <ErrorBox error={err} />
      <button disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          const b = await service.exportAll();
          const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
          const a = document.createElement('a'); a.href = url; a.download = `solar-ai-expert-backup-${b.exported_at.slice(0, 10)}.json`; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          setDone(t('backup.done', { n: Object.values(b.collections).reduce((x, v) => x + v.length, 0) }));
        } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{busy ? t('app.loading') : t('backup.download')}</button>
      {done && <p className="alert ok" role="status">{done}</p>}
    </section>
  );
}
