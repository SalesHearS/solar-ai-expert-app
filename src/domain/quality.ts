/**
 * Quality records (ISO 9001:2015 9.1.2, 10.2, 10.3; ISO 10002 complaints; IATF 16949 10.2.3 problem solving).
 *
 * A quality issue is a customer complaint, an internal nonconformity or an improvement idea. It moves
 * open → action (root cause and corrective action written) → closed (effectiveness verified by someone
 * other than the person who did the action). Customer feedback is a 1–5 score with an optional comment.
 */
export type QualityKind = 'complaint' | 'nonconformity' | 'improvement';
export type QualityStatus = 'open' | 'action' | 'closed';
export type QualitySeverity = 'low' | 'medium' | 'high';

export interface QualityIssue {
  id: string;
  tenant_id: string;
  kind: QualityKind;
  severity: QualitySeverity;
  title: string;
  description: string;
  lead_id: string | null;
  owner_uid: string;
  due_local_date: string;
  status: QualityStatus;
  root_cause: string | null;
  corrective_action: string | null;
  action_by: string | null;
  action_at: string | null;
  verification: { by: string; at: string; effective: boolean; note: string } | null;
  history: Array<{ at: string; by: string; action: string; note: string | null }>;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  schema_version: number;
}

export interface CustomerFeedback {
  id: string;
  tenant_id: string;
  lead_id: string;
  stage: 'quote' | 'installation' | 'after_sales';
  score: 1 | 2 | 3 | 4 | 5;
  comment: string;
  created_at: string;
  created_by: string;
}

/** Response targets by severity (days to a written corrective action), ISO 10002-style. */
export const ACTION_DAYS: Record<QualitySeverity, number> = { high: 2, medium: 7, low: 14 };

export class QualityError extends Error {}

export function validateNewIssue(p: { kind: string; severity: string; title: string; description: string; due_local_date: string }): string | null {
  if (!['complaint', 'nonconformity', 'improvement'].includes(p.kind)) return 'Choose the kind of issue.';
  if (!['low', 'medium', 'high'].includes(p.severity)) return 'Choose a severity.';
  if (p.title.trim().length < 3) return 'Give the issue a short title.';
  if (p.description.trim().length < 5) return 'Describe what happened.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.due_local_date)) return 'Give a due date.';
  return null;
}

/** Root cause and corrective action may only be recorded on an open issue, by its owner or a manager. */
export function canRecordAction(i: QualityIssue, uid: string, isManager: boolean): string | null {
  if (i.status !== 'open') return 'The corrective action is already recorded.';
  if (i.owner_uid !== uid && !isManager) return 'Only the owner or a manager records the corrective action.';
  return null;
}

/** Effectiveness is verified by a manager who did not record the action (four-eyes). */
export function canVerify(i: QualityIssue, uid: string, isManager: boolean): string | null {
  if (i.status !== 'action') return 'Record the root cause and corrective action first.';
  if (!isManager) return 'Only a manager verifies the corrective action.';
  if (i.action_by === uid) return 'Someone other than the person who recorded the action must verify it.';
  return null;
}

export function overdue(i: QualityIssue, todayLocal: string): boolean {
  return i.status !== 'closed' && i.due_local_date < todayLocal;
}

/** Quality KPIs for the dashboard and management review. */
export function qualityKpis(issues: QualityIssue[], feedback: CustomerFeedback[], todayLocal: string) {
  const scores = feedback.map((f) => f.score);
  const closed = issues.filter((i) => i.status === 'closed');
  const days = closed.filter((i) => i.verification).map((i) => (Date.parse(i.verification!.at) - Date.parse(i.created_at)) / 86_400_000);
  return {
    open: issues.filter((i) => i.status !== 'closed').length,
    overdue: issues.filter((i) => overdue(i, todayLocal)).length,
    complaints: issues.filter((i) => i.kind === 'complaint').length,
    closed: closed.length,
    ineffective: closed.filter((i) => i.verification && !i.verification.effective).length,
    avgDaysToClose: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
    feedbackCount: scores.length,
    avgScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
    satisfiedPct: scores.length ? Math.round((scores.filter((s) => s >= 4).length / scores.length) * 100) : null,
  };
}

// ---------- external providers (ISO 9001 8.4 / IATF 16949 8.4.2.4 supplier monitoring) ----------
export type SupplierCategory = 'equipment' | 'installation' | 'logistics' | 'other';
export type SupplierStatus = 'approved' | 'conditional' | 'blocked';
export interface SupplierScores { quality: number; delivery: number; price: number; documents: number }
export interface Supplier {
  id: string;
  tenant_id: string;
  name: string;
  category: SupplierCategory;
  scope: string;
  status: SupplierStatus;
  scores: SupplierScores;
  note: string;
  evaluated_at: string;
  evaluated_by: string;
  next_review_local_date: string;
  history: Array<{ at: string; by: string; status: SupplierStatus; scores: SupplierScores; note: string }>;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  schema_version: number;
}

/** Average of the four 1–5 scores; ≥ 4 suggests approved, ≥ 3 conditional, below that blocked. */
export function supplierRating(s: SupplierScores): { avg: number; suggested: SupplierStatus } {
  const avg = Math.round(((s.quality + s.delivery + s.price + s.documents) / 4) * 10) / 10;
  return { avg, suggested: avg >= 4 ? 'approved' : avg >= 3 ? 'conditional' : 'blocked' };
}

export function validateSupplier(p: { name: string; category: string; status: string; scores: SupplierScores; next_review_local_date: string }): string | null {
  if (p.name.trim().length < 2) return 'Give the supplier name.';
  if (!['equipment', 'installation', 'logistics', 'other'].includes(p.category)) return 'Choose a category.';
  if (!['approved', 'conditional', 'blocked'].includes(p.status)) return 'Choose a status.';
  if (Object.values(p.scores).some((v) => !(Number.isInteger(v) && v >= 1 && v <= 5))) return 'Each score is 1 to 5.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.next_review_local_date)) return 'Give the next review date.';
  return null;
}

// ---------- management review (ISO 9001 9.3 / IATF 16949 9.3.2.1) ----------
export interface ManagementReview {
  id: string;
  tenant_id: string;
  held_on: string;
  attendees: string;
  /** Figures at the time of the review, frozen. */
  inputs: Record<string, number | string | null>;
  conclusions: string;
  action_issue_ids: string[];
  created_at: string;
  created_by: string;
}
