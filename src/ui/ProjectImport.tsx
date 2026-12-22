import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { ErrorBox } from './components';

/** DEMO: load the company's project sizing file into this browser only (nothing is uploaded anywhere). */
export function ProjectImport({ onDone }: { onDone: () => void }) {
  const { service, session, mode } = useApp();
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (mode !== 'demo' || !['sales', 'manager', 'admin'].includes(session.role)) return null;
  const load = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setMsg(null);
    try {
      const r = await service.importProjects(JSON.parse(await f.text()) as unknown);
      setMsg(t('import.done', { created: r.created, skipped: r.skipped }));
      onDone();
    } catch (e) { setErr(e instanceof SyntaxError ? new Error(t('import.badFile')) : e); }
  };
  return (
    <details className="card">
      <summary>{t('import.title')}</summary>
      <p className="muted">{t('import.note')}</p>
      <ErrorBox error={err} />
      <label className="field">{t('import.choose')}
        <input type="file" accept=".json,application/json" onChange={(e) => void load(e.target.files?.[0])} />
      </label>
      {msg && <p className="alert ok" role="status">{msg}</p>}
    </details>
  );
}
