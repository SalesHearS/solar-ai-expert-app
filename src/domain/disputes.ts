/**
 * Dispute cases (02_PRODUCT_REQUIREMENTS): a dispute freezes the related evidence, gets an independent reviewer,
 * records the decision and allows one appeal decided by a second, different reviewer.
 *
 * open → under_review → decided → (appealed → appeal_review → closed) | closed
 * - Freezing: the evidence (task evidence, comments, status; or lead activities) is copied into the case with a
 *   SHA-256 over its canonical JSON, and the subject carries `dispute_id` so it cannot change while the case is open.
 * - Independence: a reviewer is never the person who raised the case nor a party to the subject.
 */
import { canonicalJson, sha256Hex } from './canonical';
import type { Role } from './types';

export type DisputeStatus = 'open' | 'under_review' | 'decided' | 'appealed' | 'appeal_review' | 'closed';
export type DisputeOutcome = 'upheld' | 'partially_upheld' | 'rejected';

export interface DisputeDecision { outcome: DisputeOutcome; note: string; by: string; at: string }

export interface Dispute {
  id: string;
  tenant_id: string;
  subject: { type: 'task' | 'lead'; id: string; title: string };
  /** Members who are parties to the subject (task creator/assignee, lead owner/assignees) plus the raiser. */
  parties: string[];
  raised_by: string;
  reason: string;
  status: DisputeStatus;
  frozen_evidence: unknown;
  evidence_hash: string;
  reviewer_uid: string | null;
  decision: DisputeDecision | null;
  appeal: { by: string; reason: string; at: string } | null;
  appeal_reviewer_uid: string | null;
  appeal_decision: DisputeDecision | null;
  history: Array<{ at: string; by: string; action: string; note: string | null }>;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  schema_version: number;
}

export class DisputeError extends Error {}

export const APPEAL_WINDOW_DAYS = 7;

export async function freezeEvidence(evidence: unknown): Promise<{ frozen: unknown; hash: string }> {
  const frozen = JSON.parse(canonicalJson(evidence)) as unknown;
  return { frozen, hash: await sha256Hex(canonicalJson(frozen)) };
}

export async function verifyEvidence(d: Pick<Dispute, 'frozen_evidence' | 'evidence_hash'>): Promise<boolean> {
  return (await sha256Hex(canonicalJson(d.frozen_evidence))) === d.evidence_hash;
}

export async function openDispute(p: { id: string; tenant_id: string; subject: Dispute['subject']; parties: string[]; raised_by: string; reason: string; evidence: unknown; now: string }): Promise<Dispute> {
  if (p.reason.trim().length < 10) throw new DisputeError('Explain the dispute in at least 10 characters.');
  if (!p.parties.includes(p.raised_by)) throw new DisputeError('Only a party to the task or lead can raise a dispute.');
  const { frozen, hash } = await freezeEvidence(p.evidence);
  return {
    id: p.id, tenant_id: p.tenant_id, subject: p.subject, parties: [...new Set(p.parties)].sort(), raised_by: p.raised_by, reason: p.reason.trim(),
    status: 'open', frozen_evidence: frozen, evidence_hash: hash, reviewer_uid: null, decision: null, appeal: null, appeal_reviewer_uid: null, appeal_decision: null,
    history: [{ at: p.now, by: p.raised_by, action: 'opened', note: p.reason.trim() }],
    created_at: p.now, created_by: p.raised_by, updated_at: p.now, updated_by: p.raised_by, schema_version: 1,
  };
}

const isManager = (r: Role) => r === 'manager' || r === 'admin';

export function assignReviewer(d: Dispute, reviewerUid: string, actor: { uid: string; role: Role }, now: string): Partial<Dispute> {
  if (!isManager(actor.role)) throw new DisputeError('Only a manager assigns reviewers.');
  if (d.parties.includes(reviewerUid)) throw new DisputeError('The reviewer must be independent: not a party to the case.');
  if (d.status === 'open') return { status: 'under_review', reviewer_uid: reviewerUid, history: [...d.history, { at: now, by: actor.uid, action: 'reviewer_assigned', note: reviewerUid }], updated_at: now, updated_by: actor.uid };
  if (d.status === 'appealed') {
    if (reviewerUid === d.reviewer_uid) throw new DisputeError('The appeal needs a different reviewer from the first decision.');
    return { status: 'appeal_review', appeal_reviewer_uid: reviewerUid, history: [...d.history, { at: now, by: actor.uid, action: 'appeal_reviewer_assigned', note: reviewerUid }], updated_at: now, updated_by: actor.uid };
  }
  throw new DisputeError(`A reviewer cannot be assigned while the case is ${d.status}.`);
}

export function decide(d: Dispute, outcome: DisputeOutcome, note: string, actor: { uid: string }, now: string): Partial<Dispute> {
  if (note.trim().length < 10) throw new DisputeError('Record the reasoning in at least 10 characters.');
  const decision: DisputeDecision = { outcome, note: note.trim(), by: actor.uid, at: now };
  if (d.status === 'under_review') {
    if (actor.uid !== d.reviewer_uid) throw new DisputeError('Only the assigned reviewer decides.');
    return { status: 'decided', decision, history: [...d.history, { at: now, by: actor.uid, action: `decided:${outcome}`, note: decision.note }], updated_at: now, updated_by: actor.uid };
  }
  if (d.status === 'appeal_review') {
    if (actor.uid !== d.appeal_reviewer_uid) throw new DisputeError('Only the appeal reviewer decides the appeal.');
    return { status: 'closed', appeal_decision: decision, history: [...d.history, { at: now, by: actor.uid, action: `appeal_decided:${outcome}`, note: decision.note }], updated_at: now, updated_by: actor.uid };
  }
  throw new DisputeError(`The case cannot be decided while it is ${d.status}.`);
}

export function appeal(d: Dispute, reason: string, actor: { uid: string }, now: string): Partial<Dispute> {
  if (d.status !== 'decided') throw new DisputeError('Only a decided case can be appealed, and only once.');
  if (!d.parties.includes(actor.uid)) throw new DisputeError('Only a party to the case can appeal.');
  if (reason.trim().length < 10) throw new DisputeError('Explain the appeal in at least 10 characters.');
  const deadline = Date.parse(d.decision!.at) + APPEAL_WINDOW_DAYS * 86_400_000;
  if (Date.parse(now) > deadline) throw new DisputeError(`The appeal window of ${APPEAL_WINDOW_DAYS} days has passed.`);
  return { status: 'appealed', appeal: { by: actor.uid, reason: reason.trim(), at: now }, history: [...d.history, { at: now, by: actor.uid, action: 'appealed', note: reason.trim() }], updated_at: now, updated_by: actor.uid };
}

export function closeCase(d: Dispute, actor: { uid: string; role: Role }, now: string): Partial<Dispute> {
  if (!isManager(actor.role)) throw new DisputeError('Only a manager closes a case.');
  if (d.status !== 'decided') throw new DisputeError('Only a decided case without a pending appeal can be closed.');
  return { status: 'closed', history: [...d.history, { at: now, by: actor.uid, action: 'closed', note: null }], updated_at: now, updated_by: actor.uid };
}

export const isActiveDispute = (d: Pick<Dispute, 'status'>) => d.status !== 'closed';
