import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox } from './components';

/** Manager: hand over all of one person's open leads and tasks (leave, departure, rebalancing). */
export function MoveWorkCard({ onDone }: { onDone: () => void }) {
  const { service, session } = useApp();
  const members = useAsync(() => service.listMembers(), [service]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [what, setWhat] = useState({ leads: true, tasks: true });
  const preview = useAsync(() => (from ? service.workloadOf(from) : Promise.resolve(null)), [service, from]);
  const [err, setErr] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!['manager', 'admin'].includes(session.role)) return null;
  const ms = members.data ?? [];
  const p = preview.data;
  const go = async () => {
    setErr(null); setDone(null);
    try {
      const r = await service.reassignAllFrom(from, to, note, what);
      setDone(t('move.done', { leads: r.leadsMoved, tasks: r.tasksMoved, frozen: r.skippedFrozen }));
      setNote(''); preview.reload(); onDone();
    } catch (e) { setErr(e); }
  };
  return (
    <div className="card">
      <h2>{t('move.title')}</h2>
      <p className="muted">{t('move.note')}</p>
      <ErrorBox error={err} />
      <div className="row">
        <label>{t('move.from')}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">—</option>
            {ms.map((m) => <option key={m.uid} value={m.uid}>{m.display_name}{m.active ? '' : ` (${t('move.inactive')})`}</option>)}
          </select>
        </label>
        <label>{t('move.to')}
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">—</option>
            {ms.filter((m) => m.active && m.uid !== from).map((m) => <option key={m.uid} value={m.uid}>{m.display_name}</option>)}
          </select>
        </label>
      </div>
      {p && <p role="status">{t('move.preview', { leads: p.leads.length, tasks: p.tasks.length, frozen: p.frozen.length })}</p>}
      <div className="row">
        <label className="check"><input type="checkbox" checked={what.leads} onChange={(e) => setWhat({ ...what, leads: e.target.checked })} /> {t('move.leads')}</label>
        <label className="check"><input type="checkbox" checked={what.tasks} onChange={(e) => setWhat({ ...what, tasks: e.target.checked })} /> {t('move.tasks')}</label>
      </div>
      <label>{t('move.reason')}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button className="primary" disabled={!from || !to || (!what.leads && !what.tasks)} onClick={go}>{t('move.button')}</button>
      {done && <p className="alert ok" role="status">{done}</p>}
    </div>
  );
}
