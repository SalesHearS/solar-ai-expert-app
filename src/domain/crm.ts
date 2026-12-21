/**
 * CRM analytics and views (pure functions): pipeline board, search/filter, due buckets, KPIs and per-rep
 * breakdown. All dates are evaluated in Asia/Ho_Chi_Minh. Values come from issued quote headers only
 * (never from previews), so a KPI always traces back to an immutable quote version.
 */
import { addDays, localDate } from '../engine/time';
import type { QuoteHeader } from './server';
import { LEAD_STATUSES, type Followup, type Lead, type LeadStatus, type Member, type Task } from './types';

export const OPEN_STAGES: LeadStatus[] = ['new', 'qualified', 'surveyed', 'quoted', 'negotiating'];
export const CLOSED_STAGES: LeadStatus[] = ['won', 'lost', 'disqualified'];
const FUNNEL: LeadStatus[] = ['new', 'qualified', 'surveyed', 'quoted', 'negotiating', 'won'];

export interface LeadFilter {
  q?: string;
  statuses?: LeadStatus[];
  ownerUid?: string | null;
  source?: string | null;
  /** 'overdue' = has a scheduled follow-up due before today; 'today' = due today; 'none' = no scheduled follow-up. */
  followup?: 'overdue' | 'today' | 'none' | null;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Accent-insensitive search over name, phone, email, address, contact and notes, plus structured filters. */
export function filterLeads(leads: readonly Lead[], f: LeadFilter, followupsByLead: ReadonlyMap<string, readonly Followup[]> = new Map(), now = new Date().toISOString()): Lead[] {
  const q = f.q ? fold(f.q.trim()) : '';
  const digits = (f.q ?? '').replace(/\D/g, '');
  const today = localDate(now);
  return leads.filter((l) => {
    if (q) {
      const hay = fold([l.customer_name, l.email, l.address, l.contact_person, l.notes, l.lead_source].join(' '));
      const phoneHit = digits.length >= 3 && l.phone_normalized.includes(digits.replace(/^84/, '0'));
      if (!hay.includes(q) && !phoneHit) return false;
    }
    if (f.statuses && f.statuses.length && !f.statuses.includes(l.status)) return false;
    if (f.ownerUid && l.owner_uid !== f.ownerUid && !l.assignee_uids.includes(f.ownerUid)) return false;
    if (f.source && fold(l.lead_source) !== fold(f.source)) return false;
    if (f.followup) {
      const sched = (followupsByLead.get(l.id) ?? []).filter((x) => x.status === 'scheduled');
      if (f.followup === 'none' && sched.length) return false;
      if (f.followup === 'overdue' && !sched.some((x) => x.due_local_date < today)) return false;
      if (f.followup === 'today' && !sched.some((x) => x.due_local_date === today)) return false;
    }
    return true;
  });
}

export interface BoardCard { lead: Lead; quoteValueVnd: number | null; nextFollowup: string | null; overdue: boolean; ownerName: string }
export interface BoardColumn { status: LeadStatus; cards: BoardCard[]; count: number; valueVnd: number }

/** Kanban columns in pipeline order, each with its count and total latest-quote value. */
export function pipelineBoard(leads: readonly Lead[], quotes: ReadonlyMap<string, QuoteHeader>, followupsByLead: ReadonlyMap<string, readonly Followup[]>, members: readonly Member[], now: string): BoardColumn[] {
  const today = localDate(now);
  const name = (uid: string) => members.find((m) => m.uid === uid)?.display_name ?? uid;
  return LEAD_STATUSES.map((status) => {
    const cards = leads.filter((l) => l.status === status).map((lead) => {
      const sched = (followupsByLead.get(lead.id) ?? []).filter((x) => x.status === 'scheduled').map((x) => x.due_local_date).sort();
      const q = quotes.get(lead.id);
      return { lead, quoteValueVnd: q?.latest_value_vnd ?? null, nextFollowup: sched[0] ?? null, overdue: (sched[0] ?? '9999') < today, ownerName: name(lead.owner_uid) };
    }).sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.nextFollowup ?? '9999').localeCompare(b.nextFollowup ?? '9999') || b.lead.updated_at.localeCompare(a.lead.updated_at));
    return { status, cards, count: cards.length, valueVnd: cards.reduce((s, c) => s + (c.quoteValueVnd ?? 0), 0) };
  });
}

/** Furthest pipeline stage a lead reached (from its status history when present). */
export function furthestStage(l: Lead): LeadStatus {
  const seen = [l.status, ...(l.status_history ?? []).map((h) => h.status)];
  let best = -1;
  for (const s of seen) best = Math.max(best, FUNNEL.indexOf(s));
  return best >= 0 ? FUNNEL[best]! : 'new';
}

export interface DueBuckets<T> { overdue: T[]; today: T[]; next7: T[]; later: T[] }

export function bucketByDue<T>(items: readonly T[], due: (t: T) => string, now: string): DueBuckets<T> {
  const today = localDate(now);
  const in7 = addDays(today, 7);
  const out: DueBuckets<T> = { overdue: [], today: [], next7: [], later: [] };
  for (const it of items) {
    const d = due(it);
    if (d < today) out.overdue.push(it);
    else if (d === today) out.today.push(it);
    else if (d <= in7) out.next7.push(it);
    else out.later.push(it);
  }
  return out;
}

export const openTask = (t: Task) => ['open', 'in_progress', 'rejected', 'submitted'].includes(t.status);

export interface Kpis {
  leads: number;
  open: number;
  byStatus: Record<LeadStatus, number>;
  /** Share of all leads that reached at least each funnel stage. */
  funnel: Array<{ stage: LeadStatus; reached: number; pct: number | null }>;
  /** Stage-to-stage conversion: reached(stage) / reached(previous stage). */
  stageConversion: Array<{ from: LeadStatus; to: LeadStatus; pct: number | null }>;
  won: number;
  lost: number;
  winRatePct: number | null;
  quotedLeads: number;
  quotedValueVnd: number;
  openPipelineValueVnd: number;
  wonValueVnd: number;
  overdueFollowups: number;
  dueTodayFollowups: number;
  overdueTasks: number;
}

export function computeKpis(leads: readonly Lead[], quotes: ReadonlyMap<string, QuoteHeader>, followups: readonly Followup[], tasks: readonly Task[], now: string): Kpis {
  const byStatus = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>;
  for (const l of leads) byStatus[l.status]++;
  const reached = (stage: LeadStatus) => leads.filter((l) => FUNNEL.indexOf(furthestStage(l)) >= FUNNEL.indexOf(stage)).length;
  const funnel = FUNNEL.map((stage) => { const r = reached(stage); return { stage, reached: r, pct: leads.length ? r / leads.length : null }; });
  const stageConversion = FUNNEL.slice(1).map((to, i) => { const a = funnel[i]!.reached; const b = funnel[i + 1]!.reached; return { from: FUNNEL[i]!, to, pct: a ? b / a : null }; });
  const val = (l: Lead) => quotes.get(l.id)?.latest_value_vnd ?? 0;
  const quoted = leads.filter((l) => quotes.has(l.id));
  const today = localDate(now);
  const sched = followups.filter((f) => f.status === 'scheduled');
  const won = byStatus.won;
  const lost = byStatus.lost;
  return {
    leads: leads.length,
    open: leads.filter((l) => OPEN_STAGES.includes(l.status)).length,
    byStatus, funnel, stageConversion, won, lost,
    winRatePct: won + lost ? won / (won + lost) : null,
    quotedLeads: quoted.length,
    quotedValueVnd: quoted.reduce((s, l) => s + val(l), 0),
    openPipelineValueVnd: leads.filter((l) => OPEN_STAGES.includes(l.status)).reduce((s, l) => s + val(l), 0),
    wonValueVnd: leads.filter((l) => l.status === 'won').reduce((s, l) => s + val(l), 0),
    overdueFollowups: sched.filter((f) => f.due_local_date < today).length,
    dueTodayFollowups: sched.filter((f) => f.due_local_date === today).length,
    overdueTasks: tasks.filter((t) => openTask(t) && t.status !== 'submitted' && t.due_local_date < today).length,
  };
}

export interface RepRow { uid: string; name: string; role: string; kpis: Kpis }

/** Per-rep KPIs (by lead owner; follow-ups by owner; tasks by assignee). */
export function kpisByRep(members: readonly Member[], leads: readonly Lead[], quotes: ReadonlyMap<string, QuoteHeader>, followups: readonly Followup[], tasks: readonly Task[], now: string): RepRow[] {
  return members.filter((m) => m.active && ['sales', 'manager'].includes(m.role)).map((m) => ({
    uid: m.uid, name: m.display_name, role: m.role,
    kpis: computeKpis(leads.filter((l) => l.owner_uid === m.uid), quotes, followups.filter((f) => f.owner_uid === m.uid), tasks.filter((t) => t.assignee_uid === m.uid), now),
  })).sort((a, b) => b.kpis.quotedValueVnd - a.kpis.quotedValueVnd || a.name.localeCompare(b.name));
}
