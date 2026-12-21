/**
 * Firestore Security Rules tests. Run inside the emulator: `npm run test:rules`.
 * Covers the access table in 05_TESTS.md plus immutability and escalation cases.
 */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
const T1 = 'tenant-a';
const T2 = 'tenant-b';
const now = '2026-12-21T09:00:00.000Z';

const member = (t: string, uid: string, role: string, active = true) => ({ uid, tenant_id: t, role, active, email: `${uid}@example.test`, display_name: uid });
const lead = (t: string, id: string, owner: string, extra: Record<string, unknown> = {}) => ({
  id, tenant_id: t, status: 'new', customer_name: 'Customer ' + id, phone: '0901234567', phone_normalized: '0901234567', email: '', email_normalized: '', address: '', address_normalized: '',
  contact_person: '', lead_source: 'test', owner_uid: owner, assignee_uids: [], notes: '', consent: null, disqualification_reason: null, lost_reason: null, duplicate_warnings: [],
  created_at: now, created_by: owner, updated_at: now, updated_by: owner, schema_version: 1, ...extra,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-solar-ai-expert', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [t, uid, role] of [[T1, 'salesA', 'sales'], [T1, 'salesB', 'sales'], [T1, 'eng', 'engineer'], [T1, 'cfo', 'cfo'], [T1, 'mgr', 'manager'], [T1, 'admin', 'admin'], [T2, 'salesX', 'sales']] as const) {
      await setDoc(doc(db, `tenants/${t}/members/${uid}`), member(t, uid, role));
    }
    await setDoc(doc(db, `tenants/${T1}/members/gone`), member(T1, 'gone', 'sales', false));
    await setDoc(doc(db, `tenants/${T1}/leads/L-A`), lead(T1, 'L-A', 'salesA'));
    await setDoc(doc(db, `tenants/${T1}/leads/L-B`), lead(T1, 'L-B', 'salesB', { assignee_uids: ['eng'] }));
    await setDoc(doc(db, `tenants/${T2}/leads/L-X`), lead(T2, 'L-X', 'salesX'));
    await setDoc(doc(db, `tenants/${T1}/quotes/Q-A`), { lead_id: 'L-A', owner_uid: 'salesA', assignee_uids: [], latest_version: 1 });
    await setDoc(doc(db, `tenants/${T1}/quotes/Q-A/versions/1`), { content_hash: 'abc', snapshot: { version: 1 } });
    await setDoc(doc(db, `tenants/${T1}/audit_events/E1`), { action: 'lead.create' });
    await setDoc(doc(db, `tenants/${T1}/pricebooks/PB1`), { tenant_id: T1, status: 'approved', items: [{ sku: 'X', unitSell: 1 }], approvedBy: 'cfo', approvalTimestamp: now, created_at: now, created_by: 'cfo', updated_at: now, updated_by: 'cfo', schema_version: 1 });
    await setDoc(doc(db, `tenants/${T1}/notifications/N1`), { recipient_uid: 'salesA', read_at: null });
    await setDoc(doc(db, `tenants/${T1}/tasks/TK1`), { tenant_id: T1, creator_uid: 'mgr', assignee_uid: 'salesA', status: 'submitted', evidence: [{ note: 'photo' }], created_at: now, created_by: 'mgr', updated_at: now, updated_by: 'mgr', schema_version: 1 });
  });
});

const as = (uid: string | null) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());

describe('lead access (05_TESTS table)', () => {
  it('DENY unauthenticated lead read', async () => {
    await assertFails(getDoc(doc(as(null), `tenants/${T1}/leads/L-A`)));
  });
  it('ALLOW owner read; DENY Sales A reading unassigned Sales B lead', async () => {
    await assertSucceeds(getDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A`)));
    await assertFails(getDoc(doc(as('salesA'), `tenants/${T1}/leads/L-B`)));
  });
  it('DENY a list query that would include other sales reps\' leads; ALLOW owner-filtered query', async () => {
    await assertFails(getDocs(collection(as('salesA'), `tenants/${T1}/leads`)));
    await assertSucceeds(getDocs(query(collection(as('salesA'), `tenants/${T1}/leads`), where('owner_uid', '==', 'salesA'))));
  });
  it('ALLOW assigned engineer; ALLOW manager and CFO tenant-wide', async () => {
    await assertSucceeds(getDoc(doc(as('eng'), `tenants/${T1}/leads/L-B`)));
    await assertFails(getDoc(doc(as('eng'), `tenants/${T1}/leads/L-A`)));
    await assertSucceeds(getDoc(doc(as('mgr'), `tenants/${T1}/leads/L-B`)));
    await assertSucceeds(getDoc(doc(as('cfo'), `tenants/${T1}/leads/L-B`)));
  });
  it('DENY cross-tenant read and write', async () => {
    await assertFails(getDoc(doc(as('salesX'), `tenants/${T1}/leads/L-A`)));
    await assertFails(getDoc(doc(as('mgr'), `tenants/${T2}/leads/L-X`)));
    await assertFails(setDoc(doc(as('salesX'), `tenants/${T1}/leads/NEW`), lead(T1, 'NEW', 'salesX')));
    await assertFails(updateDoc(doc(as('mgr'), `tenants/${T2}/leads/L-X`), { notes: 'x', updated_by: 'mgr', updated_at: now }));
  });
  it('DENY inactive members', async () => {
    await assertFails(getDoc(doc(as('gone'), `tenants/${T1}/leads/L-A`)));
  });
});

describe('lead writes', () => {
  it('ALLOW sales to create own lead; DENY creating for another owner or with forged tenant/created_by', async () => {
    await assertSucceeds(setDoc(doc(as('salesA'), `tenants/${T1}/leads/N1`), lead(T1, 'N1', 'salesA')));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/leads/N2`), lead(T1, 'N2', 'salesB', { created_by: 'salesA', updated_by: 'salesA' })));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/leads/N3`), lead(T2, 'N3', 'salesA')));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/leads/N4`), lead(T1, 'N4', 'salesA', { status: 'won' })));
  });
  it('DENY CFO creating leads (least privilege)', async () => {
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/leads/N5`), lead(T1, 'N5', 'cfo')));
  });
  it('DENY disqualification without a reason; ALLOW with a reason', async () => {
    const d = doc(as('salesA'), `tenants/${T1}/leads/L-A`);
    await assertFails(updateDoc(d, { status: 'disqualified', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(d, { status: 'disqualified', disqualification_reason: 'No suitable roof', updated_by: 'salesA', updated_at: now }));
  });
  it('DENY sales reassigning ownership; ALLOW manager', async () => {
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A`), { owner_uid: 'salesB', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('mgr'), `tenants/${T1}/leads/L-A`), { owner_uid: 'salesB', updated_by: 'mgr', updated_at: now }));
  });
  it('DENY sales reopening a closed lead; ALLOW manager', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), `tenants/${T1}/leads/L-A`), { status: 'lost', lost_reason: 'Chose competitor' }); });
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A`), { status: 'qualified', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('mgr'), `tenants/${T1}/leads/L-A`), { status: 'qualified', updated_by: 'mgr', updated_at: now }));
  });
  it('DENY deleting leads, even for admin', async () => {
    await assertFails(deleteDoc(doc(as('admin'), `tenants/${T1}/leads/L-A`)));
  });
  it('DENY rewriting activity history', async () => {
    const path = `tenants/${T1}/leads/L-A/activities/A1`;
    const a = { id: 'A1', lead_id: 'L-A', tenant_id: T1, kind: 'note', summary: 'Called', occurred_at: now, eligible_for_followup: true, created_at: now, created_by: 'salesA', updated_at: now, updated_by: 'salesA', schema_version: 1 };
    await assertSucceeds(setDoc(doc(as('salesA'), path), a));
    await assertFails(updateDoc(doc(as('salesA'), path), { summary: 'edited' }));
    await assertFails(deleteDoc(doc(as('salesA'), path)));
    await assertFails(setDoc(doc(as('salesB'), `tenants/${T1}/leads/L-A/activities/A2`), { ...a, id: 'A2', created_by: 'salesB', updated_by: 'salesB' }));
  });
});

describe('quotes, audit, pricebooks, memberships', () => {
  it('DENY any client write to issued quote versions; ALLOW owner read; DENY other sales read', async () => {
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/quotes/Q-A/versions/2`), { content_hash: 'forged' }));
    await assertFails(updateDoc(doc(as('admin'), `tenants/${T1}/quotes/Q-A/versions/1`), { content_hash: 'tampered' }));
    await assertFails(deleteDoc(doc(as('admin'), `tenants/${T1}/quotes/Q-A/versions/1`)));
    await assertSucceeds(getDoc(doc(as('salesA'), `tenants/${T1}/quotes/Q-A/versions/1`)));
    await assertFails(getDoc(doc(as('salesB'), `tenants/${T1}/quotes/Q-A/versions/1`)));
  });
  it('DENY audit writes for everyone; ALLOW manager read; DENY sales read', async () => {
    await assertFails(setDoc(doc(as('admin'), `tenants/${T1}/audit_events/E2`), { action: 'x' }));
    await assertFails(deleteDoc(doc(as('admin'), `tenants/${T1}/audit_events/E1`)));
    await assertSucceeds(getDoc(doc(as('mgr'), `tenants/${T1}/audit_events/E1`)));
    await assertFails(getDoc(doc(as('salesA'), `tenants/${T1}/audit_events/E1`)));
  });
  it('DENY editing an approved pricebook; ALLOW CFO retiring it; DENY sales writing pricebooks', async () => {
    await assertFails(updateDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB1`), { items: [{ sku: 'X', unitSell: 0 }], updated_by: 'cfo', updated_at: now }));
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/pricebooks/PB1`), { status: 'retired', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB1`), { status: 'retired', updated_by: 'cfo', updated_at: now }));
  });
  it('ALLOW CFO approving a draft only in their own name', async () => {
    const base = { tenant_id: T1, status: 'draft', items: [], approvedBy: null, approvalTimestamp: null, created_at: now, created_by: 'cfo', updated_at: now, updated_by: 'cfo', schema_version: 1 };
    await assertSucceeds(setDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB2`), base));
    await assertFails(updateDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB2`), { status: 'approved', approvedBy: 'someone-else', approvalTimestamp: now, updated_by: 'cfo', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB2`), { status: 'approved', approvedBy: 'cfo', approvalTimestamp: now, updated_by: 'cfo', updated_at: now }));
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/pricebooks/PB3`), { ...base, status: 'approved' }));
  });
  it('DENY self role escalation; ALLOW admin managing others', async () => {
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/members/salesA`), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('admin'), `tenants/${T1}/members/admin`), { role: 'sales' }));
    await assertFails(setDoc(doc(as('mgr'), `tenants/${T1}/members/new1`), member(T1, 'new1', 'sales')));
    await assertSucceeds(setDoc(doc(as('admin'), `tenants/${T1}/members/new2`), member(T1, 'new2', 'sales')));
    await assertFails(setDoc(doc(as('admin'), `tenants/${T1}/members/new3`), member(T1, 'new3', 'superuser')));
  });
  it('notifications: recipient reads and marks read only', async () => {
    await assertSucceeds(getDoc(doc(as('salesA'), `tenants/${T1}/notifications/N1`)));
    await assertFails(getDoc(doc(as('salesB'), `tenants/${T1}/notifications/N1`)));
    await assertSucceeds(updateDoc(doc(as('salesA'), `tenants/${T1}/notifications/N1`), { read_at: now }));
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/notifications/N1`), { recipient_uid: 'salesB' }));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/notifications/N2`), { recipient_uid: 'salesA' }));
  });
  it('tasks: assignee cannot accept own work; creator can', async () => {
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK1`), { status: 'accepted', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK1`), { status: 'accepted', acceptance_note: 'ok', updated_by: 'mgr', updated_at: now }));
    await assertFails(getDoc(doc(as('salesB'), `tenants/${T1}/tasks/TK1`)));
  });
});

describe('collaboration: task hand-over, comments, outbox, status history', () => {
  const task = (extra: Record<string, unknown> = {}) => ({ tenant_id: T1, creator_uid: 'mgr', assignee_uid: 'salesA', status: 'in_progress', evidence: [], created_at: now, created_by: 'mgr', updated_at: now, updated_by: 'mgr', schema_version: 1, ...extra });
  const comment = (author: string, extra: Record<string, unknown> = {}) => ({ id: 'C1', tenant_id: T1, task_id: 'TK2', author_uid: author, kind: 'comment', body: 'Please check @salesB', mentions: ['salesB'], created_at: now, created_by: author, updated_at: now, updated_by: author, schema_version: 1, ...extra });
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `tenants/${T1}/tasks/TK2`), task());
      await setDoc(doc(ctx.firestore(), `tenants/${T1}/tasks/TK2/comments/C0`), comment('mgr', { id: 'C0' }));
      await setDoc(doc(ctx.firestore(), `tenants/${T1}/outbox/O1`), { channel: 'telegram', status: 'pending' });
    });
  });
  it('ALLOW the assignee to hand a task to another member (back to open); DENY handing to a non-member or keeping it in progress', async () => {
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2`), { assignee_uid: 'nobody', status: 'open', updated_by: 'salesA', updated_at: now }));
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2`), { assignee_uid: 'gone', status: 'open', updated_by: 'salesA', updated_at: now })); // inactive member
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2`), { assignee_uid: 'salesB', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2`), { assignee_uid: 'salesB', status: 'open', updated_by: 'salesA', updated_at: now }));
  });
  it('DENY creating a task for an inactive member', async () => {
    await assertFails(setDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK9`), task({ assignee_uid: 'gone', status: 'open' })));
    await assertSucceeds(setDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK8`), task({ assignee_uid: 'salesB', status: 'open' })));
  });
  it('DENY reassigning by someone outside the task, and reassigning a submitted task', async () => {
    await assertFails(updateDoc(doc(as('salesB'), `tenants/${T1}/tasks/TK2`), { assignee_uid: 'salesB', status: 'open', updated_by: 'salesB', updated_at: now }));
    await assertFails(updateDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK1`), { assignee_uid: 'salesB', status: 'open', updated_by: 'mgr', updated_at: now }));
  });
  it('ALLOW participants to comment as themselves; DENY forged author, outsiders, edits and deletes', async () => {
    await assertSucceeds(setDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2/comments/C1`), comment('salesA')));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2/comments/C2`), comment('mgr', { id: 'C2' })));
    await assertFails(setDoc(doc(as('salesB'), `tenants/${T1}/tasks/TK2/comments/C3`), comment('salesB', { id: 'C3' })));
    await assertFails(updateDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK2/comments/C0`), { body: 'edited' }));
    await assertFails(deleteDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK2/comments/C0`)));
    await assertSucceeds(getDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK2/comments/C0`)));
    await assertFails(getDoc(doc(as('salesB'), `tenants/${T1}/tasks/TK2/comments/C0`)));
  });
  it('DENY clients writing the channel outbox or forging notifications; ALLOW managers to read the outbox', async () => {
    await assertFails(setDoc(doc(as('mgr'), `tenants/${T1}/outbox/O2`), { channel: 'zalo', status: 'pending' }));
    await assertFails(getDoc(doc(as('salesA'), `tenants/${T1}/outbox/O1`)));
    await assertSucceeds(getDoc(doc(as('mgr'), `tenants/${T1}/outbox/O1`)));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/notifications/N9`), { recipient_uid: 'salesB', kind: 'mention' }));
  });
  it('DENY rewriting a lead\'s status history', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), `tenants/${T1}/leads/L-A`), { status_history: [{ status: 'new', at: now, by: 'salesA' }, { status: 'qualified', at: now, by: 'salesA' }] }); });
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A`), { status_history: [], updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A`), { status: 'qualified', status_history: [{ status: 'new', at: now, by: 'salesA' }, { status: 'qualified', at: now, by: 'salesA' }, { status: 'qualified', at: now, by: 'salesA' }], updated_by: 'salesA', updated_at: now }));
  });
  it('DENY skipping pipeline stages (new → won) and reopening to anything but qualified; ALLOW the normal next stage', async () => {
    const upd = (who: string, status: string, extra: Record<string, unknown> = {}) => updateDoc(doc(as(who), `tenants/${T1}/leads/L-A`), { status, updated_by: who, updated_at: now, ...extra });
    await assertFails(upd('salesA', 'won'));
    await assertFails(upd('salesA', 'quoted'));
    await assertSucceeds(upd('salesA', 'qualified'));
    await assertSucceeds(upd('salesA', 'lost', { lost_reason: 'Went with a competitor' }));
    await assertFails(upd('salesA', 'qualified'));
    await assertFails(upd('mgr', 'won'));
    await assertSucceeds(upd('mgr', 'qualified', { lost_reason: null }));
  });
  it('activity mentions must be a short list', async () => {
    const act = (m: unknown) => ({ id: 'A1', tenant_id: T1, lead_id: 'L-A', kind: 'note', summary: 'hi @salesB', occurred_at: now, eligible_for_followup: true, mentions: m, created_at: now, created_by: 'salesA', updated_at: now, updated_by: 'salesA', schema_version: 1 });
    await assertSucceeds(setDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A/activities/A1`), act(['salesB'])));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A/activities/A2`), act('salesB')));
  });
});

describe('document sync records and storage settings', () => {
  it('ALLOW lead-access read of sync records; DENY other reps and every client write; settings writable by admin only', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `tenants/${T1}/leads/L-A/doc_sync/S1`), { id: 'S1', lead_id: 'L-A', status: 'synced' });
    });
    await assertSucceeds(getDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A/doc_sync/S1`)));
    await assertSucceeds(getDoc(doc(as('mgr'), `tenants/${T1}/leads/L-A/doc_sync/S1`)));
    await assertFails(getDoc(doc(as('salesB'), `tenants/${T1}/leads/L-A/doc_sync/S1`)));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/leads/L-A/doc_sync/S2`), { id: 'S2', status: 'synced' }));
    await assertFails(updateDoc(doc(as('admin'), `tenants/${T1}/leads/L-A/doc_sync/S1`), { status: 'failed' }));
    await assertFails(setDoc(doc(as('mgr'), `tenants/${T1}/settings/document_storage`), { provider: 'gdrive', simulated: true, root_folder_name: 'X' }));
    await assertSucceeds(setDoc(doc(as('admin'), `tenants/${T1}/settings/document_storage`), { provider: 'gdrive', simulated: true, root_folder_name: 'X' }));
  });
});

describe('CFO commercial policy', () => {
  it('ALLOW the CFO to set valid thresholds as themself; DENY sales, forged setters, DEMO flags and out-of-range values', async () => {
    const pol = (extra: Record<string, unknown> = {}) => ({ max_discount_pct: 5, min_margin_pct: 12, version: now, demo: false, set_by: 'cfo', set_at: now, ...extra });
    await assertSucceeds(setDoc(doc(as('cfo'), `tenants/${T1}/settings/commercial_policy`), pol()));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/settings/commercial_policy`), pol({ set_by: 'salesA' })));
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/settings/commercial_policy`), pol({ set_by: 'admin' })));
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/settings/commercial_policy`), pol({ demo: true })));
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/settings/commercial_policy`), pol({ max_discount_pct: 80 })));
    await assertFails(setDoc(doc(as('cfo'), `tenants/${T1}/settings/document_storage`), { provider: 'gdrive' }));
  });
});

describe('dispute cases', () => {
  const hash = 'a'.repeat(64);
  const dispute = (extra: Record<string, unknown> = {}) => ({ id: 'D1', tenant_id: T1, subject: { type: 'task', id: 'TK3', title: 'x' }, parties: ['mgr', 'salesA'], raised_by: 'salesA', reason: 'Evidence was ignored by reviewer', status: 'open', frozen_evidence: { a: 1 }, evidence_hash: hash, reviewer_uid: null, decision: null, appeal: null, appeal_reviewer_uid: null, appeal_decision: null, history: [{ at: now, by: 'salesA', action: 'opened', note: null }], created_at: now, created_by: 'salesA', updated_at: now, updated_by: 'salesA', schema_version: 1, ...extra });
  const h = (n: number) => Array.from({ length: n }, () => ({ at: now, by: 'x', action: 'a', note: null }));
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `tenants/${T1}/tasks/TK3`), { tenant_id: T1, creator_uid: 'mgr', assignee_uid: 'salesA', status: 'in_progress', evidence: [], created_at: now, created_by: 'mgr', updated_at: now, updated_by: 'mgr', schema_version: 1 });
    });
  });
  it('ALLOW a party to raise and freeze; DENY outsiders, forged raisers and pre-decided cases', async () => {
    await assertFails(setDoc(doc(as('salesB'), `tenants/${T1}/disputes/D1`), dispute({ raised_by: 'salesB', created_by: 'salesB', updated_by: 'salesB' })));
    await assertFails(setDoc(doc(as('salesA'), `tenants/${T1}/disputes/D1`), dispute({ status: 'decided' })));
    await assertSucceeds(setDoc(doc(as('salesA'), `tenants/${T1}/disputes/D1`), dispute()));
    // freezing the task needs an existing case
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK3`), { dispute_id: 'NOPE', updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK3`), { dispute_id: 'D1', updated_by: 'salesA', updated_at: now }));
    // while frozen, nobody changes the task, and only a manager clears the freeze
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK3`), { status: 'submitted', evidence: [{ note: 'late' }], updated_by: 'salesA', updated_at: now }));
    await assertFails(updateDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK3`), { status: 'cancelled', updated_by: 'mgr', updated_at: now }));
    await assertFails(updateDoc(doc(as('salesA'), `tenants/${T1}/tasks/TK3`), { dispute_id: null, updated_by: 'salesA', updated_at: now }));
    await assertSucceeds(updateDoc(doc(as('mgr'), `tenants/${T1}/tasks/TK3`), { dispute_id: null, updated_by: 'mgr', updated_at: now }));
  });
  it('reviewer must be independent; evidence and hash never change; only the reviewer decides', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), `tenants/${T1}/disputes/D1`), dispute()); });
    const ref = (who: string) => doc(as(who), `tenants/${T1}/disputes/D1`);
    await assertFails(updateDoc(ref('mgr'), { status: 'under_review', reviewer_uid: 'salesA', history: h(2), updated_by: 'mgr', updated_at: now }));
    await assertFails(updateDoc(ref('salesA'), { status: 'under_review', reviewer_uid: 'eng', history: h(2), updated_by: 'salesA', updated_at: now }));
    await assertFails(updateDoc(ref('mgr'), { status: 'under_review', reviewer_uid: 'eng', evidence_hash: 'b'.repeat(64), history: h(2), updated_by: 'mgr', updated_at: now }));
    await assertSucceeds(updateDoc(ref('mgr'), { status: 'under_review', reviewer_uid: 'eng', history: h(2), updated_by: 'mgr', updated_at: now }));
    await assertFails(updateDoc(ref('mgr'), { status: 'decided', decision: { outcome: 'upheld', note: 'n', by: 'mgr', at: now }, history: h(3), updated_by: 'mgr', updated_at: now }));
    await assertSucceeds(updateDoc(ref('eng'), { status: 'decided', decision: { outcome: 'rejected', note: 'Evidence was complete', by: 'eng', at: now }, history: h(3), updated_by: 'eng', updated_at: now }));
    await assertSucceeds(getDoc(ref('eng')));
    await assertFails(getDoc(ref('salesB')));
    // one appeal by a party, decided by a different independent reviewer
    await assertFails(updateDoc(ref('salesB'), { status: 'appealed', appeal: { by: 'salesB', reason: 'r', at: now }, history: h(4), updated_by: 'salesB', updated_at: now }));
    await assertSucceeds(updateDoc(ref('salesA'), { status: 'appealed', appeal: { by: 'salesA', reason: 'New facts appeared', at: now }, history: h(4), updated_by: 'salesA', updated_at: now }));
    await assertFails(updateDoc(ref('mgr'), { status: 'appeal_review', appeal_reviewer_uid: 'eng', history: h(5), updated_by: 'mgr', updated_at: now }));
    await assertSucceeds(updateDoc(ref('mgr'), { status: 'appeal_review', appeal_reviewer_uid: 'cfo', history: h(5), updated_by: 'mgr', updated_at: now }));
    await assertSucceeds(updateDoc(ref('cfo'), { status: 'closed', appeal_decision: { outcome: 'upheld', note: 'Appeal accepted', by: 'cfo', at: now }, history: h(6), updated_by: 'cfo', updated_at: now }));
    await assertFails(deleteDoc(ref('mgr')));
  });
});
