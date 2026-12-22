/**
 * "What to do next": turns the CRM state into a short, ordered action list so reps do not have to hunt for work,
 * and a per-rep attention summary so the sales lead (CSMO / manager) can coach without opening every lead.
 * Pure and deterministic; dates are Asia/Ho_Chi_Minh local dates.
 */
import type { Followup, Lead, Member, Task } from './types';
import { addDays, localDate } from '../engine/time';

export type ActionKind = 'followup_overdue' | 'followup_today' | 'quoted_no_next_step' | 'no_next_step' | 'stale';
export interface NextAction { kind: ActionKind; lead_id: string; lead_name: string; owner_uid: string; followup_id: string | null; due_local_date: string | null; days_idle: number | null }

const CLOSED = ['won', 'lost', 'disqualified'];
const RANK: Record<ActionKind, number> = { followup_overdue: 0, followup_today: 1, quoted_no_next_step: 2, no_next_step: 3, stale: 4 };
export const STALE_DAYS = 7;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** One action per open lead (the most urgent one), most urgent first, then oldest. */
export function nextActions(leads: readonly Lead[], followupsByLead: ReadonlyMap<string, readonly Followup[]>, now: string): NextAction[] {
  const today = localDate(now);
  const out: NextAction[] = [];
  for (const l of leads) {
    if (CLOSED.includes(l.status)) continue;
    const scheduled = (followupsByLead.get(l.id) ?? []).filter((f) => f.status === 'scheduled').sort((a, b) => a.due_at.localeCompare(b.due_at));
    const first = scheduled[0];
    const base = { lead_id: l.id, lead_name: l.customer_name, owner_uid: l.owner_uid };
    const idle = daysBetween(localDate(l.updated_at), today);
    if (first && first.due_local_date < today) out.push({ ...base, kind: 'followup_overdue', followup_id: first.id, due_local_date: first.due_local_date, days_idle: null });
    else if (first && first.due_local_date === today) out.push({ ...base, kind: 'followup_today', followup_id: first.id, due_local_date: first.due_local_date, days_idle: null });
    else if (!first) out.push({ ...base, kind: ['quoted', 'negotiating'].includes(l.status) ? 'quoted_no_next_step' : 'no_next_step', followup_id: null, due_local_date: null, days_idle: idle });
    else if (idle >= STALE_DAYS) out.push({ ...base, kind: 'stale', followup_id: first.id, due_local_date: first.due_local_date, days_idle: idle });
  }
  return out.sort((a, b) => RANK[a.kind] - RANK[b.kind] || (a.due_local_date ?? '').localeCompare(b.due_local_date ?? '') || (b.days_idle ?? 0) - (a.days_idle ?? 0) || a.lead_name.localeCompare(b.lead_name));
}

export interface RepAttention { uid: string; name: string; open_leads: number; overdue_followups: number; no_next_step: number; stale: number; overdue_tasks: number; score: number }

/** Per-rep attention summary for the team lead, the reps who need help first. */
export function teamAttention(members: readonly Member[], leads: readonly Lead[], followupsByLead: ReadonlyMap<string, readonly Followup[]>, tasks: readonly Task[], now: string): RepAttention[] {
  const today = localDate(now);
  const acts = nextActions(leads, followupsByLead, now);
  return members.filter((m) => m.active && ['sales', 'manager'].includes(m.role)).map((m) => {
    const mine = acts.filter((a) => a.owner_uid === m.uid);
    const r = {
      uid: m.uid, name: m.display_name,
      open_leads: leads.filter((l) => l.owner_uid === m.uid && !CLOSED.includes(l.status)).length,
      overdue_followups: mine.filter((a) => a.kind === 'followup_overdue').length,
      no_next_step: mine.filter((a) => a.kind === 'no_next_step' || a.kind === 'quoted_no_next_step').length,
      stale: mine.filter((a) => a.kind === 'stale').length,
      overdue_tasks: tasks.filter((t) => t.assignee_uid === m.uid && ['open', 'in_progress', 'rejected'].includes(t.status) && t.due_local_date < today).length,
    };
    return { ...r, score: r.overdue_followups * 3 + r.no_next_step * 2 + r.stale + r.overdue_tasks * 2 };
  }).filter((r) => r.open_leads > 0 || r.overdue_tasks > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export const tomorrow = (now: string) => addDays(localDate(now), 1);
