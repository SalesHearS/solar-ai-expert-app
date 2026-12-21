import { useState } from 'react';
import { t } from '../i18n';
import { useApp } from './AppContext';
import { useAsync } from './useAsync';
import { ErrorBox, Select, TextInput } from './components';
import { fmtDateTime } from './format';
import type { Member, Task } from '../domain/types';
import { RaiseDispute } from './pages/DisputesPage';

/** Comments (with @mentions), hand-over to another member, and the task's history notes. */
export function TaskThread({ task, members, onChange }: { task: Task; members: readonly Member[]; onChange: () => void }) {
  const { service } = useApp();
  const comments = useAsync(() => service.listTaskComments(task.id), [service, task.id, task.updated_at]);
  const [body, setBody] = useState('');
  const [to, setTo] = useState('');
  const [why, setWhy] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const name = (uid: string) => members.find((m) => m.uid === uid)?.display_name ?? uid;
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); comments.reload(); onChange(); } catch (e) { setErr(e); } };
  const canHandOver = ['open', 'in_progress', 'rejected'].includes(task.status);
  return (
    <details>
      <summary>{t('tasks.thread', { n: comments.data?.length ?? 0 })}</summary>
      <ErrorBox error={comments.error ?? err} />
      <ul className="list comments">
        {(comments.data ?? []).map((c) => (
          <li key={c.id}>
            <span className="muted">{fmtDateTime(c.created_at)} · {name(c.author_uid)}{c.kind !== 'comment' ? ` · ${t(`tasks.commentKind.${c.kind}`)}` : ''}</span>
            <div>{c.body}</div>
          </li>
        ))}
      </ul>
      <div className="row">
        <TextInput label={t('tasks.comment')} hint={t('tasks.mentionHint')} value={body} onChange={setBody} />
        <button disabled={!body.trim()} onClick={() => void run(async () => { await service.addTaskComment(task.id, body); setBody(''); })}>{t('tasks.postComment')}</button>
      </div>
      {task.dispute_id ? <p className="alert warn">{t('disputes.frozenNotice')}</p> : <RaiseDispute subject={{ type: 'task', id: task.id }} onDone={onChange} />}
      {canHandOver && !task.dispute_id && (
        <div className="row">
          <Select label={t('tasks.handOverTo')} value={to} onChange={setTo} options={[{ value: '', label: '—' }, ...members.filter((m) => m.active && m.uid !== task.assignee_uid).map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))]} />
          <TextInput label={t('tasks.handOverWhy')} value={why} onChange={setWhy} />
          <button disabled={!to || why.trim().length < 3} onClick={() => void run(async () => { await service.reassignTask(task.id, to, why); setTo(''); setWhy(''); })}>{t('tasks.handOver')}</button>
        </div>
      )}
    </details>
  );
}
