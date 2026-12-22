import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, Select, TextInput } from './components';
import { localDate } from '../engine/time';

/** Team page: who was trained on what, by whom, and the result (competence evidence, ISO 9001 7.2). */
export function TrainingCard() {
  const { service, session } = useApp();
  const list = useAsync(() => service.listTrainingSessions().catch(() => []), [service]);
  const members = useAsync(() => service.listMembers(), [service]);
  const [p, setP] = useState({ member: '', topic: '', trainer: session.displayName, held_on: localDate(new Date().toISOString()), result: 'competent' as 'competent' | 'needs_practice', note: '' });
  const [err, setErr] = useState<unknown>(null);
  const can = ['manager', 'admin'].includes(session.role);
  const name = (uid: string) => members.data?.find((m) => m.uid === uid)?.display_name ?? uid;
  const active = (members.data ?? []).filter((m) => m.active);
  return (
    <section className="card" aria-label={t('training.title')}>
      <h2>{t('training.title')}</h2>
      <p className="muted">{t('training.intro')}</p>
      <ErrorBox error={err ?? list.error} />
      {!list.data?.length ? <p className="muted">{t('training.none')}</p> : (
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>{t('training.member')}</th><th>{t('training.topic')}</th><th>{t('training.trainer')}</th><th>{t('training.date')}</th><th>{t('training.result')}</th></tr></thead>
          <tbody>{list.data.map((r) => <tr key={r.id}><td>{name(r.member_uid)}</td><td>{r.topic}{r.note ? <div className="muted">{r.note}</div> : null}</td><td>{r.trainer}</td><td>{r.held_on}</td><td><span className={`badge ${r.result === 'competent' ? 'ok' : 'warn'}`}>{t(`training.result.${r.result}`)}</span></td></tr>)}</tbody>
        </table></div>
      )}
      {can && active.length > 0 && (
        <details>
          <summary>{t('training.add')}</summary>
          <div className="grid2">
            <Select label={t('training.member')} value={p.member || active[0]!.uid} onChange={(v) => setP({ ...p, member: v })} options={active.map((m) => ({ value: m.uid, label: m.display_name }))} />
            <TextInput label={t('training.topic')} hint={t('training.topicHint')} value={p.topic} onChange={(v) => setP({ ...p, topic: v })} />
            <TextInput label={t('training.trainer')} value={p.trainer} onChange={(v) => setP({ ...p, trainer: v })} />
            <TextInput label={t('training.date')} type="date" value={p.held_on} onChange={(v) => setP({ ...p, held_on: v })} />
            <Select label={t('training.result')} value={p.result} onChange={(v) => setP({ ...p, result: v })} options={(['competent', 'needs_practice'] as const).map((r) => ({ value: r, label: t(`training.result.${r}`) }))} />
            <TextInput label={t('training.note')} value={p.note} onChange={(v) => setP({ ...p, note: v })} />
          </div>
          <button className="primary" disabled={p.topic.trim().length < 3} onClick={async () => { setErr(null); try { await service.recordTraining({ member_uid: p.member || active[0]!.uid, topic: p.topic, trainer: p.trainer, held_on: p.held_on, result: p.result, note: p.note }); setP({ ...p, topic: '', note: '' }); list.reload(); } catch (e) { setErr(e); } }}>{t('training.save')}</button>
        </details>
      )}
    </section>
  );
}
