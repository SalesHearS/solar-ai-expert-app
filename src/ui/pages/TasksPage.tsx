import { useState } from 'react';
import { t } from '../../i18n';
import { useApp } from '../AppContext';
import { useAsync } from '../useAsync';
import { ErrorBox, Select, TextInput } from '../components';
import { fmtDateTime } from '../format';
import { ValidationError } from '../../data/service';
import { localDate } from '../../engine/time';
import type { Task } from '../../domain/types';
import { Link } from 'react-router-dom';
import { TaskThread } from '../TaskThread';

export function TasksPage() {
  const { service, session } = useApp();
  const tasks = useAsync(() => service.listTasks(), [service]);
  const members = useAsync(() => service.listMembers(), [service]);
  const [f, setF] = useState({ title: '', assignee_uid: '', due_local_date: '', priority: 'normal' as Task['priority'], checklist: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<unknown>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const today = localDate(new Date());
  const [view, setView] = useState<'all' | 'mine' | 'created' | 'overdue'>('all');
  const shown = (tasks.data ?? []).filter((tk) => view === 'all' || (view === 'mine' && tk.assignee_uid === session.uid) || (view === 'created' && tk.creator_uid === session.uid) || (view === 'overdue' && ['open', 'in_progress', 'rejected'].includes(tk.status) && tk.due_local_date < today));
  const nameOf = (uid: string) => members.data?.find((m) => m.uid === uid)?.display_name ?? uid;
  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); tasks.reload(); } catch (e) { setErr(e); } };
  return (
    <>
      <h1>{t('tasks.title')}</h1>
      <ErrorBox error={tasks.error ?? err} />
      <div className="row"><Select label={t('tasks.view')} value={view} onChange={setView} options={(['all', 'mine', 'created', 'overdue'] as const).map((v) => ({ value: v, label: t(`tasks.view.${v}`) }))} /></div>
      <ul className="list card">
        {shown.map((tk) => {
          const mine = tk.assignee_uid === session.uid;
          const creator = tk.creator_uid === session.uid || ['manager', 'admin'].includes(session.role);
          return (
            <li key={tk.id}>
              <strong>{tk.title}</strong> <span className="badge">{t(`tasks.status.${tk.status}`)}</span> <span className="badge">{t(`tasks.priority.${tk.priority}`)}</span>
              {['open', 'in_progress', 'rejected'].includes(tk.status) && tk.due_local_date < today && <span className="badge err">{t('tasks.overdue')}</span>}
              <div className="muted">{t('tasks.due')}: {tk.due_local_date} · {t('tasks.assignee')}: {nameOf(tk.assignee_uid)} · by {nameOf(tk.creator_uid)}{tk.lead_id && <> · <Link to={`/leads/${tk.lead_id}`}>{t('inbox.openLead')}</Link></>}</div>
              {tk.checklist.map((c, i) => (
                <label key={i} className="check"><input type="checkbox" checked={c.done} disabled={!mine || !['in_progress', 'rejected'].includes(tk.status)} onChange={() => run(() => service.toggleChecklist(tk.id, i))} /> {c.text}</label>
              ))}
              {tk.evidence.length > 0 && <ul>{tk.evidence.map((e, i) => <li key={i} className="muted">{fmtDateTime(e.added_at)} · {e.note}</li>)}</ul>}
              {tk.acceptance_note && <p className="muted">{tk.acceptance_note}</p>}
              <div className="row">
                <TextInput label={t('tasks.note')} value={notes[tk.id] ?? ''} onChange={(v) => setNotes({ ...notes, [tk.id]: v })} />
                {mine && tk.status === 'open' && <button onClick={() => run(() => service.moveTask(tk.id, 'in_progress', null))}>{t('tasks.start')}</button>}
                {mine && tk.status === 'rejected' && <button onClick={() => run(() => service.moveTask(tk.id, 'in_progress', null))}>{t('tasks.start')}</button>}
                {mine && ['in_progress'].includes(tk.status) && <button onClick={() => run(async () => { await service.addEvidence(tk.id, notes[tk.id] ?? ''); setNotes({ ...notes, [tk.id]: '' }); })}>{t('tasks.addEvidence')}</button>}
                {mine && tk.status === 'in_progress' && <button className="primary" onClick={() => run(() => service.moveTask(tk.id, 'submitted', null))}>{t('tasks.submit')}</button>}
                {creator && !mine && tk.status === 'submitted' && <button className="primary" onClick={() => run(() => service.moveTask(tk.id, 'accepted', notes[tk.id] || 'Accepted'))}>{t('tasks.accept')}</button>}
                {creator && !mine && tk.status === 'submitted' && <button className="danger" onClick={() => run(() => service.moveTask(tk.id, 'rejected', notes[tk.id] ?? ''))}>{t('tasks.reject')}</button>}
              </div>
              <TaskThread task={tk} members={members.data ?? []} onChange={tasks.reload} />
            </li>
          );
        })}
        {tasks.data && shown.length === 0 && <li className="muted">{t('app.none')}</li>}
      </ul>
      <form className="card" onSubmit={(e) => { e.preventDefault(); setErrors({}); void run(async () => { try { await service.createTask({ title: f.title, assignee_uid: f.assignee_uid || session.uid, due_local_date: f.due_local_date, priority: f.priority, lead_id: null, checklist: f.checklist.split('\n') }); setF({ ...f, title: '', checklist: '' }); } catch (x) { if (x instanceof ValidationError) setErrors(x.fieldErrors); else throw x; } }); }}>
        <h2>{t('tasks.new')}</h2>
        <div className="grid2">
          <TextInput label={t('tasks.taskTitle')} required value={f.title} onChange={(v) => setF({ ...f, title: v })} error={errors.title} />
          <Select label={t('tasks.assignee')} value={f.assignee_uid || session.uid} onChange={(v) => setF({ ...f, assignee_uid: v })} options={(members.data ?? []).map((m) => ({ value: m.uid, label: `${m.display_name} (${t(`role.${m.role}`)})` }))} />
          <TextInput label={t('tasks.due')} type="date" required value={f.due_local_date} onChange={(v) => setF({ ...f, due_local_date: v })} error={errors.due_local_date} />
          <Select label={t('tasks.priority')} value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={(['low', 'normal', 'high', 'urgent'] as const).map((p) => ({ value: p, label: t(`tasks.priority.${p}`) }))} />
        </div>
        <label className="field">{t('tasks.checklist')}<textarea value={f.checklist} onChange={(e) => setF({ ...f, checklist: e.target.value })} /></label>
        <button type="submit" className="primary">{t('tasks.new')}</button>
      </form>
    </>
  );
}
