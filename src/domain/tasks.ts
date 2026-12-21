/** Task lifecycle: open → in_progress → submitted (evidence required) → accepted / rejected (back to in_progress). */
import { localDate } from '../engine/time';
import type { Task, TaskStatus } from './types';

export class TaskError extends Error {}

const ALLOWED: Record<TaskStatus, TaskStatus[]> = {
  open: ['in_progress', 'cancelled'],
  in_progress: ['submitted', 'cancelled'],
  submitted: ['accepted', 'rejected'],
  rejected: ['in_progress', 'cancelled'],
  accepted: [],
  cancelled: [],
};

export function taskTransition(t: Task, to: TaskStatus, actorUid: string, note: string | null): Partial<Task> {
  if (!ALLOWED[t.status].includes(to)) throw new TaskError(`Cannot move a task from ${t.status} to ${to}.`);
  if (to === 'in_progress' && actorUid !== t.assignee_uid) throw new TaskError('Only the assignee can start the task.');
  if (to === 'submitted') {
    if (actorUid !== t.assignee_uid) throw new TaskError('Only the assignee can submit the task.');
    if (t.evidence.length === 0) throw new TaskError('Add at least one piece of evidence before submitting.');
    if (t.checklist.some((c) => !c.done)) throw new TaskError('Complete every checklist item before submitting.');
  }
  if (to === 'accepted' || to === 'rejected') {
    if (actorUid !== t.creator_uid) throw new TaskError('Only the task creator can accept or reject it.');
    if (actorUid === t.assignee_uid) throw new TaskError('The assignee cannot accept their own task.');
    if (to === 'rejected' && !(note && note.trim().length >= 3)) throw new TaskError('A rejection note is required.');
  }
  return { status: to, acceptance_note: to === 'accepted' || to === 'rejected' ? (note?.trim() ?? null) : t.acceptance_note };
}

/** Tasks overdue in Asia/Ho_Chi_Minh and not yet escalated. */
export function tasksToEscalate(tasks: readonly Task[], now: string): string[] {
  const today = localDate(now);
  return tasks.filter((t) => !t.escalated && ['open', 'in_progress', 'rejected'].includes(t.status) && t.due_local_date < today).map((t) => t.id);
}
