/**
 * Follow-up scheduling in Asia/Ho_Chi_Minh.
 * - Routine follow-ups: 3, 7, 15 or 30 calendar days after the latest eligible activity.
 * - Custom: a user-selected exact date overrides the routine default.
 * - Won/lost/disqualified leads: routine reminders are suppressed.
 * - The scheduler is idempotent: each (follow-up, due date) produces at most one notification.
 */
import { addDays, BUSINESS_TZ, localDate, parseLocalDate, zonedTimeToUtc } from '../engine/time';
import type { Followup, Lead, LeadStatus } from './types';

export const ROUTINE_OFFSETS = [3, 7, 15, 30] as const;
export type RoutineOffset = (typeof ROUTINE_OFFSETS)[number];
export const REMINDER_HOUR_LOCAL = 9;
export const TERMINAL_STATUSES: readonly LeadStatus[] = ['won', 'lost', 'disqualified'];

export type FollowupChoice = { kind: 'routine'; offsetDays: RoutineOffset } | { kind: 'custom'; date: string };

export interface PlannedDue { due_local_date: string; due_at: string; kind: 'routine' | 'custom'; offset_days: RoutineOffset | null }

export class FollowupError extends Error {}

export function planDue(baseInstant: string, choice: FollowupChoice, now: string, tz: string = BUSINESS_TZ): PlannedDue {
  const today = localDate(now, tz);
  let date: string;
  if (choice.kind === 'routine') {
    if (!ROUTINE_OFFSETS.includes(choice.offsetDays)) throw new FollowupError('Routine follow-up must be 3, 7, 15 or 30 days.');
    date = addDays(localDate(baseInstant, tz), choice.offsetDays);
  } else {
    parseLocalDate(choice.date);
    if (choice.date < today) throw new FollowupError('A custom follow-up date cannot be in the past.');
    date = choice.date;
  }
  const { year, month, day } = parseLocalDate(date);
  return { due_local_date: date, due_at: zonedTimeToUtc(year, month, day, REMINDER_HOUR_LOCAL, 0, tz).toISOString(), kind: choice.kind, offset_days: choice.kind === 'routine' ? choice.offsetDays : null };
}

/**
 * When an eligible activity happens, routine follow-ups that are still scheduled are re-based on it.
 * Custom follow-ups are left alone (custom dates override defaults).
 */
export function rebaseRoutine(followups: readonly Followup[], activityInstant: string, now: string, tz: string = BUSINESS_TZ): Array<{ id: string; patch: Pick<Followup, 'due_local_date' | 'due_at'> }> {
  return followups
    .filter((f) => f.status === 'scheduled' && f.kind === 'routine' && f.offset_days !== null)
    .map((f) => {
      const p = planDue(activityInstant, { kind: 'routine', offsetDays: f.offset_days as RoutineOffset }, now, tz);
      return { id: f.id, patch: { due_local_date: p.due_local_date, due_at: p.due_at } };
    });
}

/** Routine follow-ups to suppress when a lead becomes won/lost/disqualified. */
export function followupsToSuppress(lead: Pick<Lead, 'status'>, followups: readonly Followup[]): string[] {
  if (!TERMINAL_STATUSES.includes(lead.status)) return [];
  return followups.filter((f) => f.status === 'scheduled' && f.kind === 'routine').map((f) => f.id);
}

export function snooze(f: Followup, newDate: string, now: string, tz: string = BUSINESS_TZ): Pick<Followup, 'due_local_date' | 'due_at' | 'snoozed_from' | 'kind' | 'offset_days'> {
  if (f.status !== 'scheduled') throw new FollowupError('Only scheduled follow-ups can be snoozed.');
  const p = planDue(now, { kind: 'custom', date: newDate }, now, tz);
  return { due_local_date: p.due_local_date, due_at: p.due_at, snoozed_from: f.due_local_date, kind: 'custom', offset_days: null };
}

export function idempotencyKey(f: Pick<Followup, 'tenant_id' | 'id' | 'due_local_date'>): string {
  return `${f.tenant_id}:followup:${f.id}:${f.due_local_date}`;
}

export interface SchedulerResult {
  toNotify: Array<{ key: string; followup_id: string; recipient_uid: string; lead_id: string }>;
  toSuppress: string[];
  skippedAlreadySent: number;
}

/**
 * Pure scheduler step. `alreadySent` is the set of idempotency keys already recorded (server side this is a
 * transactional create on notifications/{key}, so concurrent runs cannot both succeed).
 */
export function runScheduler(now: string, followups: readonly Followup[], leadStatus: ReadonlyMap<string, LeadStatus>, alreadySent: ReadonlySet<string>): SchedulerResult {
  const res: SchedulerResult = { toNotify: [], toSuppress: [], skippedAlreadySent: 0 };
  const seenThisRun = new Set<string>();
  for (const f of followups) {
    if (f.status !== 'scheduled') continue;
    const st = leadStatus.get(f.lead_id);
    if (st && TERMINAL_STATUSES.includes(st) && f.kind === 'routine') { res.toSuppress.push(f.id); continue; }
    if (f.due_at > now) continue;
    const key = idempotencyKey(f);
    if (alreadySent.has(key) || seenThisRun.has(key)) { res.skippedAlreadySent++; continue; }
    seenThisRun.add(key);
    res.toNotify.push({ key, followup_id: f.id, recipient_uid: f.owner_uid, lead_id: f.lead_id });
  }
  return res;
}
