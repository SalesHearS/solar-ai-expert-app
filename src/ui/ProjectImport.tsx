import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { ErrorBox } from './components';

/** Load the company's project sizing file: into this browser in DEMO, into the company's database in the official version. */
export function ProjectImport({ onDone }: { onDone: () => void }) {
  const { service, session, mode } = useApp();
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!['sales', 'manager', 'admin'].includes(session.role)) return null;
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
      <summary>{t(mode === 'demo' ? 'import.title' : 'import.titleLive')}</summary>
      <p className="muted">{t(mode === 'demo' ? 'import.note' : 'import.noteLive')}</p>
      <ErrorBox error={err} />
      <label className="field">{t('import.choose')}
        <input type="file" accept=".json,application/json" onChange={(e) => void load(e.target.files?.[0])} />
      </label>
      {msg && <p className="alert ok" role="status">{msg}</p>}
    </details>
  );
}
