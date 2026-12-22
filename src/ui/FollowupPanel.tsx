import { useState } from 'react';
import { tx } from '../i18n/stored';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, TextInput } from './components';
import { ROUTINE_OFFSETS, type FollowupChoice } from '../domain/followup';
import { localDate } from '../engine/time';

export function FollowupPanel({ leadId, closed, onChange, refreshKey = 0 }: { leadId: string; closed: boolean; onChange?: () => void; refreshKey?: number }) {
  const { service } = useApp();
  const { data, error, reload } = useAsync(() => service.listFollowups(leadId), [service, leadId, refreshKey]);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<Record<string, string>>({});
  const [snooze, setSnooze] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); reload(); onChange?.(); } catch (e) { setErr(e); } };
  const schedule = (c: FollowupChoice) => run(() => service.scheduleFollowup(leadId, c, note));
  const today = localDate(new Date());
  return (
    <section className="card" aria-labelledby={`fu-${leadId}`}>
      <h2 id={`fu-${leadId}`}>{t('followup.title')}</h2>
      <ErrorBox error={error ?? err} />
      <ul className="list">
        {(data ?? []).map((f) => (
          <li key={f.id}>
            <strong>{t('followup.due', { date: f.due_local_date })}</strong> <span className="badge">{t(`followup.kind.${f.kind}`)}{f.offset_days ? ` +${f.offset_days}d` : ''}</span>{' '}
            <span className={`badge ${f.status === 'scheduled' && f.due_local_date < today ? 'err' : ''}`}>{t(`followup.status.${f.status}`)}</span>
            {f.note && <div className="muted">{tx(f.note)}</div>}
            {f.status === 'scheduled' && (
              <div className="row">
                <TextInput label={t('followup.outcome')} value={outcome[f.id] ?? ''} onChange={(v) => setOutcome({ ...outcome, [f.id]: v })} />
                <button onClick={() => run(() => service.completeFollowup(leadId, f.id, outcome[f.id] || 'Done'))}>{t('followup.done')}</button>
                <TextInput label={t('followup.snooze')} type="date" min={today} value={snooze[f.id] ?? ''} onChange={(v) => setSnooze({ ...snooze, [f.id]: v })} />
                <button disabled={!snooze[f.id]} onClick={() => run(() => service.snoozeFollowup(leadId, f.id, snooze[f.id]!))}>{t('followup.snooze')}</button>
              </div>
            )}
          </li>
        ))}
        {data && data.length === 0 && <li className="muted">{t('app.none')}</li>}
      </ul>
      <h3>{t('followup.schedule')}</h3>
      <TextInput label={t('followup.note')} value={note} onChange={setNote} />
      <div className="actions">
        {!closed && ROUTINE_OFFSETS.map((d) => <button key={d} onClick={() => schedule({ kind: 'routine', offsetDays: d })}>{t('followup.inDays', { days: d })}</button>)}
      </div>
      <div className="row">
        <TextInput label={t('followup.custom')} type="date" min={today} value={custom} onChange={setCustom} />
        <button disabled={!custom} onClick={() => schedule({ kind: 'custom', date: custom })}>{t('followup.schedule')}</button>
      </div>
    </section>
  );
}
