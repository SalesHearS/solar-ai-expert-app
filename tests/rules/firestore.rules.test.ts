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
