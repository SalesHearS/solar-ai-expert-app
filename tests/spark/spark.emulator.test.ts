/**
 * Free Spark plan end to end: the real app service (SalesService + browser "server" steps) talks to the Firestore
 * emulator under firestore.spark.rules, signed in as invited Google accounts through the Auth emulator.
 * Run: npm run test:spark
 */
import { readFileSync } from 'node:fs';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { GoogleAuthProvider, connectAuthEmulator, getAuth, signInWithCredential, type User } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimInvite } from '../../src/data/firebase';
import { FirestoreStore } from '../../src/data/firestoreStore';
import { SalesService, browserServerApi, type Session } from '../../src/data/service';
import { DEMO_TENANT, seedDemo } from '../../src/data/demoSeed';
import type { DocStore, Filter } from '../../src/data/store';
import type { Member, Role } from '../../src/domain/types';
import { surveyFor } from '../unit/helpers';

const PROJECT = 'demo-solar-ai-expert';
const T = DEMO_TENANT;
const FS = 'http://127.0.0.1:8080';
const apps: FirebaseApp[] = [];

// ---- emulator plumbing -------------------------------------------------------------------------------------
const enc = (v: unknown): unknown => {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
};
/** Seeds through the emulator REST API as "owner" (bypasses rules), like the provisioning script does. */
class OwnerStore implements DocStore {
  readonly mode = 'firebase' as const;
  async set<T extends object>(path: string, data: T): Promise<void> {
    const res = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: (enc(data) as { mapValue: { fields: unknown } }).mapValue.fields }) });
    if (!res.ok) throw new Error(`seed ${path}: ${res.status} ${await res.text()}`);
  }
  async create<T extends object>(path: string, data: T) { await this.set(path, data); }
  async get<T>(): Promise<T | null> { return null; }
  async update(): Promise<void> { throw new Error('not used'); }
  async list<T>(_c: string, _f?: Filter[]): Promise<T[]> { return []; }
}

let n = 0;
async function signIn(email: string): Promise<{ app: FirebaseApp; db: Firestore; user: User }> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: `${PROJECT}.firebaseapp.com` }, `u${n++}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: `google-${email}`, email, email_verified: true, name: email.split('@')[0] })));
  return { app, db, user: cred.user };
}

/** Sign in, claim the invitation, and build the app service exactly as FirebaseGate does on the Spark plan. */
async function join(email: string): Promise<{ svc: SalesService; db: Firestore; uid: string }> {
  const { db, user } = await signIn(email);
  const tenant = await claimInvite(db, user, T);
  expect(tenant).toBe(T);
  const m = (await getDoc(doc(db, `tenants/${T}/members/${user.uid}`))).data() as Member;
  const session: Session = { uid: user.uid, tenantId: T, role: m.role, displayName: m.display_name, email: m.email };
  const store = new FirestoreStore(db);
  // allowDemo: the test tenant is priced with the DEMO pricebook; production keeps it off (VITE_ALLOW_DEMO_QUOTES).
  return { svc: new SalesService(store, session, browserServerApi(store, () => session, () => new Date().toISOString(), { allowDemo: true, discountsNeedCfo: true, scopedReminders: true })), db, uid: user.uid };
}

beforeAll(async () => {
  await fetch(`${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  const rules = readFileSync(process.env.SPARK_RULES_FILE ?? 'firestore.spark.rules', 'utf8');
  const r = await fetch(`${FS}/emulator/v1/projects/${PROJECT}:securityRules`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }) });
  if (!r.ok) throw new Error(`rules: ${r.status} ${await r.text()}`);
  const owner = new OwnerStore();
  await seedDemo(owner, new Date().toISOString());
  // What the deploy workflow's bootstrap does: the owner's admin invitation.
  await owner.set(`tenants/${T}/invites/owner@hears.test`, { email: 'owner@hears.test', tenant_id: T, role: 'admin', display_name: 'Owner', invited_by: 'bootstrap', invited_at: new Date().toISOString(), accepted_uid: null, accepted_at: null });
});
afterAll(async () => { for (const a of apps) await deleteApp(a); });

type Joined = Awaited<ReturnType<typeof join>>;
const team: Record<string, Joined> = {};

describe('Spark plan: invitations', () => {
  it('the owner joins as admin and invites the team; each person joins with exactly the invited role', async () => {
    team.admin = await join('owner@hears.test');
    expect(team.admin.svc.session.role).toBe('admin');
    for (const [email, role] of [['sy@hears.test', 'sales'], ['nguyet@hears.test', 'cfo'], ['csmo@hears.test', 'manager']] as Array<[string, Role]>) {
      await team.admin.svc.inviteMember({ email, display_name: email.split('@')[0]!, role });
    }
    expect((await team.admin.svc.listInvites()).filter((i) => !i.accepted_uid).map((i) => i.email).sort()).toEqual(['csmo@hears.test', 'nguyet@hears.test', 'sy@hears.test']);
    team.sy = await join('sy@hears.test');
    team.cfo = await join('nguyet@hears.test');
    team.csmo = await join('csmo@hears.test');
    expect([team.sy.svc.session.role, team.cfo.svc.session.role, team.csmo.svc.session.role]).toEqual(['sales', 'cfo', 'manager']);
    // Every member can list colleagues (assignment lists, CFO routing); the invitation is now used.
    expect((await team.sy.svc.listMembers()).some((m) => m.uid === team.cfo!.uid)).toBe(true);
    expect((await team.admin.svc.listInvites()).find((i) => i.email === 'sy@hears.test')!.accepted_uid).toBe(team.sy.uid);
  });

  it('an invitation is used once; nobody joins uninvited or raises their own role', async () => {
    const again = await signIn('sy@hears.test');
    expect(await claimInvite(again.db, again.user, T)).toBeNull();
    const stranger = await signIn('stranger@else.test');
    expect(await claimInvite(stranger.db, stranger.user, T)).toBeNull();
    await expect(setDoc(doc(stranger.db, `tenants/${T}/members/${stranger.user.uid}`), { uid: stranger.user.uid, tenant_id: T, role: 'admin', active: true, email: 'stranger@else.test', display_name: 'x' })).rejects.toThrow();
    await expect(setDoc(doc(stranger.db, `userTenants/${stranger.user.uid}`), { tenant_id: T })).rejects.toThrow();
    await expect(updateDoc(doc(team.sy!.db, `tenants/${T}/members/${team.sy!.uid}`), { role: 'admin' })).rejects.toThrow();
    await expect(team.sy!.svc.inviteMember({ email: 'x@y.test', display_name: 'x', role: 'admin' })).rejects.toThrow(/Only an admin/);
  });

  it('an admin can rename a member; nobody else can', async () => {
    await team.admin!.svc.setMember(team.csmo!.uid, { display_name: 'Cường (CSMO)' });
    expect((await team.admin!.svc.listMembers()).find((m) => m.uid === team.csmo!.uid)!.display_name).toBe('Cường (CSMO)');
    await expect(team.admin!.svc.setMember(team.csmo!.uid, { display_name: '  ' })).rejects.toThrow(/1 to 80/);
    await expect(team.sy!.svc.setMember(team.csmo!.uid, { display_name: 'x' })).rejects.toThrow(/Only an admin/);
    await team.admin!.svc.setMember(team.csmo!.uid, { display_name: 'csmo' });
  });
});

describe('Spark plan: the sales flow with no server', () => {
  let leadId = '';
  it('sales creates a lead with consent, saves a survey and issues a quote with a discount that waits for the CFO', async () => {
    const sy = team.sy!.svc;
    const now = new Date().toISOString();
    const lead = await sy.createLead({ customer_name: 'Khách thử Spark', phone: '0901 111 222' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'test', method: 'written', recorded_at: now, recorded_by: team.sy!.uid } });
    leadId = lead.id;
    await sy.saveSurvey({ ...surveyFor(lead.id, team.sy!.uid, now), tenant_id: T });
    const qv = await sy.issueQuote(lead.id, 30, undefined, { vnd: 1_000_000, reason: 'Khách giới thiệu' });
    expect(qv.snapshot.issued_by_uid).toBe(team.sy!.uid);
    expect((await sy.listQuoteVersions(lead.id)).map((q) => q.snapshot.version)).toEqual([1]);
    const commercial = (await team.cfo!.svc.listApprovals()).find((a) => a.quote_id === lead.id && a.kind === 'commercial')!;
    // Without a server, every discount goes to the CFO, even inside the policy thresholds.
    expect(commercial.status).toBe('pending');
    expect(commercial.policy_check?.reasons.join(' ')).toMatch(/Discounts need CFO approval/);
    // The CFO was notified in the app.
    expect((await team.cfo!.svc.inbox()).notifications.some((x) => x.lead_id === lead.id)).toBe(true);
    await team.cfo!.svc.decideApproval(commercial.id, 'commercial', true, 'Đồng ý');
    expect((await team.cfo!.svc.listApprovals()).find((a) => a.id === commercial.id)!.status).toBe('approved');
  });

  it('issued records cannot be forged or changed from a browser', async () => {
    const db = team.sy!.db;
    await expect(updateDoc(doc(db, `tenants/${T}/quotes/${leadId}/versions/1`), { content_hash: 'x' })).rejects.toThrow();
    const v1 = (await getDoc(doc(db, `tenants/${T}/quotes/${leadId}/versions/1`))).data()!;
    await expect(setDoc(doc(db, `tenants/${T}/quotes/${leadId}/versions/2`), { ...v1, snapshot: { ...(v1.snapshot as object), version: 2, issued_by_uid: team.cfo!.uid } })).rejects.toThrow();
    await expect(setDoc(doc(db, `tenants/${T}/approvals/fake`), { id: 'fake', tenant_id: T, kind: 'commercial', status: 'approved', quote_id: leadId, requested_by: team.sy!.uid, decided_by: 'policy:x', policy_check: { needs_cfo: false }, discount_vnd: 5_000_000 })).rejects.toThrow();
    const pending = (await team.cfo!.svc.listApprovals()).find((a) => a.quote_id === leadId && a.kind === 'technical')!;
    await expect(updateDoc(doc(db, `tenants/${T}/approvals/${pending.id}`), { status: 'approved', decided_by: team.sy!.uid, decision_note: 'self', decided_at: 'x', updated_at: 'x', updated_by: team.sy!.uid })).rejects.toThrow();
    await expect(setDoc(doc(db, `tenants/${T}/audit_events/forged`), { id: 'forged', tenant_id: T, actor_uid: team.cfo!.uid, action: 'x' })).rejects.toThrow();
  });

  it('follow-ups, reminders, tasks and the team view work for each role', async () => {
    const sy = team.sy!.svc;
    expect((await sy.listFollowups(leadId)).length).toBeGreaterThan(0); // automatic call-back after the quote
    await expect(sy.runReminders()).resolves.toMatchObject({ notified: expect.any(Number) });
    await expect(team.csmo!.svc.runReminders()).resolves.toBeDefined();
    const task = await team.csmo!.svc.createTask({ title: 'Gọi lại khách', assignee_uid: team.sy!.uid, due_local_date: '2026-12-01', priority: 'high', lead_id: null, checklist: [] });
    expect((await sy.listTasks()).some((x) => x.id === task.id)).toBe(true);
    const row = (await team.csmo!.svc.teamAttention()).find((r) => r.uid === team.sy!.uid)!;
    expect(row.overdue_tasks).toBe(1);
    expect(await team.csmo!.svc.nudgeRep(team.sy!.uid)).not.toBeNull();
  });

  it('the CFO loads and confirms EVN tariffs; sales imports projects from the sizing file', async () => {
    const r = await team.cfo!.svc.loadEvnTariffs();
    expect(r.added).toBe(62);
    await team.cfo!.svc.reviewTariff('EVN-SH-2892-vat8');
    expect((await team.sy!.svc.listTariffs()).find((d) => d.id === 'EVN-SH-2892-vat8')!.tariff.reviewedBy).toMatch(/nguyet/);
    await expect(team.sy!.svc.reviewTariff('EVN-SH-2892-vat10')).rejects.toThrow(/Only the CFO/);
    const prices = { format: 'sae-install-prices-v1', source: 'test sheet', lines: [{ id: 'flush-labor', group: 'flush', label_vi: 'Nhân công', basis: 'cost', vat: 'incl', vat_rate: 0.08, unit: 'vnd_per_kwp', min: 500, max: 700 }] };
    await expect(team.sy!.svc.importInstallPrices(prices)).rejects.toThrow(/CFO or an admin/);
    expect(await team.cfo!.svc.importInstallPrices(prices)).toEqual({ added: 1, updated: 0, kept: 0 });
    expect(await team.cfo!.svc.importInstallPrices(prices)).toEqual({ added: 0, updated: 1, kept: 0 });
    await team.cfo!.svc.setInstallTiers('flush-labor', [{ upToKwp: 20, vndPerKwp: 700 }, { upToKwp: null, vndPerKwp: 500 }]);
    await team.cfo!.svc.reviewInstallPrice('flush-labor');
    expect(await team.cfo!.svc.importInstallPrices(prices)).toEqual({ added: 0, updated: 0, kept: 1 });
    const seen = (await team.sy!.svc.listInstallPrices())[0]!;
    expect(seen.reviewed_by).toMatch(/nguyet/);
    expect(seen.tiers).toHaveLength(2);
    await expect(team.sy!.svc.reviewInstallPrice('flush-labor')).rejects.toThrow(/Only the CFO/);
    const file = { format: 'sae-project-import-v1', source: 'test sheet', projects: [{ ref: 'T-1', title: 'Dự án thử', contact_person: 'Anh A', site_name: null, address: 'Địa chỉ thử', maps_url: null, gps: null, roofs: [], monthly_kwh_min: null, monthly_kwh_max: null, daily_kwh_min: null, daily_kwh_max: null, grid_phase: null, recommended: [], alternatives: [], inverter: null, battery: null, notes: [] }] };
    const imp = await team.sy!.svc.importProjects(file);
    expect(imp.created).toBe(1);
    expect((await team.sy!.svc.importProjects(file)).skipped).toBe(1);
  });

  it('quality issues need a second manager to verify; feedback and privacy requests work through the rules', async () => {
    const lead = await team.sy!.svc.createLead({ customer_name: 'Khách chất lượng', phone: '0903 333 444', address: 'Q5' }, { acknowledgedDuplicates: false, consent: null });
    const i = await team.sy!.svc.raiseQualityIssue({ kind: 'complaint', severity: 'medium', title: 'Gọi lại trễ', description: 'Khách chờ 3 ngày chưa được gọi lại', lead_id: lead.id, owner_uid: team.csmo!.uid, due_local_date: '2026-12-29' });
    await team.csmo!.svc.recordQualityAction(i.id, 'No reminder after quote', 'Auto call-back after each quote');
    // the person who acted cannot close it, even writing directly
    await expect(updateDoc(doc(team.csmo!.db, `tenants/${T}/quality_issues/${i.id}`), { status: 'closed', updated_by: team.csmo!.uid, updated_at: new Date().toISOString(), history: [...i.history, { at: 'x', by: 'x', action: 'x', note: null }, { at: 'y', by: 'y', action: 'y', note: null }] })).rejects.toThrow();
    await team.admin!.svc.verifyQualityAction(i.id, true, 'checked next quotes');
    expect((await team.sy!.svc.listQualityIssues()).find((x) => x.id === i.id)!.status).toBe('closed');
    await team.sy!.svc.addFeedback(lead.id, 'quote', 4, 'ok');
    expect((await team.cfo!.svc.listFeedback()).length).toBeGreaterThan(0);
    const x = await team.csmo!.svc.exportCustomerData(lead.id);
    expect(x.lead.phone).toBe('0903 333 444');
    await team.admin!.svc.eraseCustomerData(lead.id, 'Customer asked on 22/12/2026');
    expect((await team.sy!.svc.getLead(lead.id))!.phone).toBe('');
    await team.admin!.svc.setGridFactor({ tCo2PerMWh: 0.6187, year: 2024, source: 'Công văn 11232/BNNMT-BĐKH' });
    expect((await team.sy!.svc.getGridFactor()).set).toBe(true);
    await team.csmo!.svc.recordTraining({ member_uid: team.sy!.uid, topic: 'Site survey', trainer: 'CSMO', held_on: '2026-12-27', result: 'competent', note: '' });
    await expect(team.sy!.svc.recordTraining({ member_uid: team.sy!.uid, topic: 'Self', trainer: 'me', held_on: '2026-12-27', result: 'competent', note: '' })).rejects.toThrow();
    await team.cfo!.svc.saveSupplierEvaluation({ id: null, name: 'Khung Thép A', category: 'installation', scope: 'khung', status: 'conditional', scores: { quality: 4, delivery: 3, price: 4, documents: 3 }, note: '', next_review_local_date: '2027-06-01' });
    const r = await team.csmo!.svc.recordManagementReview({ held_on: '2026-12-22', attendees: 'Owner, CFO, CSMO', conclusions: 'First review before go-live.', actions: [{ title: 'Confirm tariffs', owner_uid: team.cfo!.uid, due_local_date: '2026-12-26' }] });
    expect(r.action_issue_ids).toHaveLength(1);
    await team.sy!.svc.acknowledgeGuide('2026-12-22');
    expect((await team.admin!.svc.listTrainingRecords()).some((x) => x.uid === team.sy!.uid)).toBe(true);
    expect((await team.admin!.svc.exportAll()).collections.quality_issues!.length).toBeGreaterThan(0);
    expect((await team.admin!.svc.setupChecklist()).length).toBe(12);
    await team.sy!.svc.recordSignIn();
    expect((await team.admin!.svc.lastSignIns())[team.sy!.uid]).toBeTruthy();
  });
});
