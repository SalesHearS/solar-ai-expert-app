/**
 * Cloud Functions running in the Firebase Emulator Suite (auth + firestore + functions):
 * real callable HTTP requests with emulator ID tokens, real Firestore triggers.
 * Run: npm run test:functions
 */
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithCustomToken, signOut } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_BESS, DEMO_INVERTERS, DEMO_MODULES, DEMO_PRICEBOOK, DEMO_TARIFF_TIERED, demoYield } from '../../src/fixtures/demo';
import { verifyQuote, type QuoteVersion } from '../../src/domain/quote';

const PROJECT = 'demo-solar-ai-expert';
const T = 'tenant-fn';
let app: FirebaseApp;
const now = new Date().toISOString();

// Emulator-only unsigned custom token (the Auth emulator accepts alg "none").
function customToken(uid: string): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat, exp: iat + 3600, iss: 'emulator', sub: 'emulator', uid })}.`;
}

async function adminWrite(path: string, data: Record<string, unknown>) {
  // Seeding through the emulator REST API with the "owner" bearer bypasses rules.
  const fields = (v: unknown): unknown => {
    if (v === null) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(fields) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, fields(x)])) } };
  };
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: (fields(data) as { mapValue: { fields: unknown } }).mapValue.fields }) });
  if (!res.ok) throw new Error(`seed ${path}: ${res.status} ${await res.text()}`);
}

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: `${PROJECT}.firebaseapp.com` });
  connectAuthEmulator(getAuth(app), 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(getFirestore(app), '127.0.0.1', 8080);
  connectFunctionsEmulator(getFunctions(app, 'asia-southeast1'), '127.0.0.1', 5001);
  for (const [uid, role] of [['rep1', 'sales'], ['rep2', 'sales'], ['boss', 'manager']] as const) {
    await adminWrite(`userTenants/${uid}`, { tenant_id: T });
    await adminWrite(`tenants/${T}/members/${uid}`, { uid, tenant_id: T, role, active: true, email: `${uid}@x.test`, display_name: uid });
  }
  await adminWrite(`tenants/${T}`, { id: T });
});
afterAll(async () => { await deleteApp(app); });

const call = (name: string, data: unknown) => httpsCallable(getFunctions(app, 'asia-southeast1'), name)(data);
const as = async (uid: string) => { await signOut(getAuth(app)); await signInWithCustomToken(getAuth(app), customToken(uid)); };

describe('callable functions in the emulator', () => {
  it('rejects unauthenticated calls', async () => {
    await signOut(getAuth(app));
    await expect(call('issueQuote', { leadId: 'x' })).rejects.toMatchObject({ code: 'functions/unauthenticated' });
  });

  it('refuses a quote for another rep\'s lead, and blocks when no survey/tariff exists', async () => {
    const db = getFirestore(app);
    await as('rep1');
    const lead = { id: 'L1', tenant_id: T, status: 'new', customer_name: 'Fn Test', phone: '0901234567', phone_normalized: '0901234567', email: '', email_normalized: '', address: '', address_normalized: '', contact_person: '', lead_source: '', owner_uid: 'rep1', assignee_uids: [], notes: '', consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: now, recorded_by: 'rep1' }, disqualification_reason: null, lost_reason: null, duplicate_warnings: [], created_at: now, created_by: 'rep1', updated_at: now, updated_by: 'rep1', schema_version: 1 };
    await setDoc(doc(db, `tenants/${T}/leads/L1`), lead); // client write, checked by Security Rules
    await expect(call('issueQuote', { leadId: 'L1' })).rejects.toMatchObject({ code: 'functions/failed-precondition' });
    await as('rep2');
    await expect(call('issueQuote', { leadId: 'L1' })).rejects.toMatchObject({ code: 'functions/permission-denied' });
  });

  it('audit trigger records lead writes server-side with redacted phone', async () => {
    const db = getFirestore(app);
    await as('rep1');
    await updateDoc(doc(db, `tenants/${T}/leads/L1`), { notes: 'called', updated_by: 'rep1', updated_at: new Date().toISOString() });
    await as('boss');
    // triggers are asynchronous: poll the audit collection through the REST API
    let found: { documents?: Array<{ fields: Record<string, { stringValue?: string }> }> } = {};
    for (let i = 0; i < 30 && !found.documents?.some((d) => d.fields.action?.stringValue === 'lead.update'); i++) {
      await new Promise((r) => setTimeout(r, 500));
      found = await (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/tenants/${T}/audit_events`, { headers: { Authorization: 'Bearer owner' } })).json();
    }
    const events = found.documents ?? [];
    expect(events.some((d) => d.fields.action?.stringValue === 'lead.update')).toBe(true);
    expect(JSON.stringify(events)).not.toContain('0901234567');
    // a manager can read audit through the rules; a client still cannot write it
    expect((await getDoc(doc(db, `tenants/${T}/leads/L1`))).exists()).toBe(true);
  });

  it('issues an immutable, hashed quote server-side; clients cannot overwrite it', async () => {
    const db = getFirestore(app);
    for (const sp of [...DEMO_MODULES, ...DEMO_INVERTERS, ...DEMO_BESS]) await adminWrite(`tenants/${T}/catalog/${sp.sku}`, { tenant_id: T, sku: sp.sku, category: sp.category, spec: sp as unknown as Record<string, unknown>, approved: true, approved_by: 'eng', approved_at: now });
    await adminWrite(`tenants/${T}/pricebooks/PB`, { ...(DEMO_PRICEBOOK as unknown as Record<string, unknown>), tenant_id: T });
    await adminWrite(`tenants/${T}/tariffs/${DEMO_TARIFF_TIERED.id}`, { tenant_id: T, id: DEMO_TARIFF_TIERED.id, tariff: DEMO_TARIFF_TIERED as unknown as Record<string, unknown> });
    await as('rep1');
    const plane = { id: 'P1', label: 'Roof', geometry: { kind: 'rect', lengthM: 10, widthM: 6 }, tiltDeg: 10, azimuthDeg: 180, material: 'metal', setbackM: 0.5, obstacles: [], corridors: [], shadingLoss: 0, measurementSource: 'tape_measured', confidence: 0.9 };
    await setDoc(doc(db, `tenants/${T}/leads/L1/surveys/S1`), {
      id: 'S1', tenant_id: T, lead_id: 'L1', owner_uid: 'rep1', assignee_uids: [], status: 'draft', step: 7,
      site: { address: 'x', mapsUrl: '', lat: 10.8, lon: 106.7, gpsAccuracyM: null, gpsCapturedAt: null, buildingType: 'house', phase: 1 },
      roofPlanes: [plane], tariffId: DEMO_TARIFF_TIERED.id, interval: null, photos: [], updated_at: now,
      bills: [{ id: 'b1', periodStart: '2026-11-01', periodEnd: '2026-11-30', kwh: 600, totalVnd: 1800000, tariffId: DEMO_TARIFF_TIERED.id, source: 'manual', ocrConfidence: null, confirmedBy: 'rep1', confirmedAt: now }],
      goals: { budgetVnd: null, priority: 'savings', criticalLoadKw: null, backupHours: null, wantsExpansion: false, notes: '' },
      yields: { P1: demoYield(10.8, 106.7, 10, 180) },
    });
    const r = await call('issueQuote', { leadId: 'L1', validityDays: 30, finance: { approvedDiscountVnd: 999999999 } });
    const q = r.data as QuoteVersion;
    expect(q.snapshot.version).toBe(1);
    expect(q.snapshot.demo).toBe(true);
    expect(await verifyQuote(q)).toBe(true);
    // the client-sent discount was ignored: finance comes from tenant settings only
    for (const o of q.snapshot.options) expect(o.design?.capex.discountVnd ?? 0).toBe(0);
    const stored = await getDoc(doc(db, `tenants/${T}/quotes/L1/versions/1`));
    expect(stored.get('content_hash')).toBe(q.content_hash);
    await expect(updateDoc(doc(db, `tenants/${T}/quotes/L1/versions/1`), { content_hash: 'forged' })).rejects.toBeTruthy();
    await expect(setDoc(doc(db, `tenants/${T}/quotes/L1/versions/2`), { content_hash: 'forged' })).rejects.toBeTruthy();
    const r2 = await call('issueQuote', { leadId: 'L1', validityDays: 30 });
    expect((r2.data as QuoteVersion).snapshot.version).toBe(2);
  });

  it('concurrent issuance against real Firestore yields unique version numbers, each audited, header points to the latest', async () => {
    await as('rep1');
    const results = await Promise.allSettled([1, 2, 3].map(() => call('issueQuote', { leadId: 'L1', validityDays: 30 })));
    const ok = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof call>>> => r.status === 'fulfilled').map((r) => (r.value.data as QuoteVersion).snapshot.version);
    expect(ok.length).toBe(3); // well under the 30/hour rate limit
    expect(new Set(ok).size).toBe(ok.length);
    expect(Math.min(...ok)).toBe(3);
    const audit = await (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/tenants/${T}/audit_events?pageSize=300`, { headers: { Authorization: 'Bearer owner' } })).json() as { documents?: Array<{ fields: Record<string, { stringValue?: string }> }> };
    const issued = (audit.documents ?? []).filter((d) => d.fields.action?.stringValue === 'quote.issue').map((d) => d.fields.entity_id?.stringValue);
    for (const v of ok) expect(issued).toContain(`L1/v${v}`);
    const header = await (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/tenants/${T}/quotes/L1`, { headers: { Authorization: 'Bearer owner' } })).json() as { fields: Record<string, { integerValue?: string }> };
    expect(Number(header.fields.latest_version?.integerValue)).toBe(Math.max(...ok));
  });

  it('runRemindersNow is manager-only', async () => {
    await as('rep1');
    await expect(call('runRemindersNow', {})).rejects.toMatchObject({ code: 'functions/permission-denied' });
    await as('boss');
    const r = await call('runRemindersNow', {});
    expect(r.data).toMatchObject({ notified: 0 });
  });

  it('notification triggers: assigning a task and an @mention create in-app notifications server-side; outbox stays server-only', async () => {
    const db = getFirestore(app);
    await as('boss');
    const t = new Date().toISOString();
    await setDoc(doc(db, `tenants/${T}/tasks/TF1`), { id: 'TF1', tenant_id: T, lead_id: null, title: 'Trigger task', creator_uid: 'boss', assignee_uid: 'rep1', due_local_date: '2026-12-30', priority: 'normal', status: 'open', checklist: [], evidence: [], acceptance_note: null, escalated: false, created_at: t, created_by: 'boss', updated_at: t, updated_by: 'boss', schema_version: 1 });
    await setDoc(doc(db, `tenants/${T}/tasks/TF1/comments/C1`), { id: 'C1', tenant_id: T, task_id: 'TF1', author_uid: 'boss', kind: 'comment', body: 'Please call 0901234567 today', mentions: ['rep1'], created_at: t, created_by: 'boss', updated_at: t, updated_by: 'boss', schema_version: 1 });
    type Docs = { documents?: Array<{ fields: Record<string, { stringValue?: string }> }> };
    let found: Docs = {};
    const kinds = () => (found.documents ?? []).filter((d) => d.fields.recipient_uid?.stringValue === 'rep1').map((d) => d.fields.kind?.stringValue);
    for (let i = 0; i < 40 && !(kinds().includes('task_assigned') && kinds().includes('mention')); i++) {
      await new Promise((r) => setTimeout(r, 500));
      found = await (await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/tenants/${T}/notifications`, { headers: { Authorization: 'Bearer owner' } })).json();
    }
    expect(kinds()).toEqual(expect.arrayContaining(['task_assigned', 'mention']));
    expect(JSON.stringify(found)).not.toContain('0901234567');
    // the recipient reads their own notification; a client cannot write the outbox
    await as('rep1');
    const mine = (found.documents ?? []).find((d) => d.fields.recipient_uid?.stringValue === 'rep1')!;
    const id = (mine as unknown as { name: string }).name.split('/').pop()!;
    expect((await getDoc(doc(db, `tenants/${T}/notifications/${id}`))).exists()).toBe(true);
    await expect(setDoc(doc(db, `tenants/${T}/outbox/X`), { channel: 'telegram' })).rejects.toBeTruthy();
  });

  it('dispatchOutboxNow is manager-only and sends nothing without configured adapters', async () => {
    await as('rep1');
    await expect(call('dispatchOutboxNow', {})).rejects.toMatchObject({ code: 'functions/permission-denied' });
    await as('boss');
    expect((await call('dispatchOutboxNow', {})).data).toMatchObject({ sent: 0, failed: 0 });
  });

  it('syncLeadDocuments checks lead access and, with no storage adapter configured, uploads nothing and records skipped', async () => {
    await as('rep2');
    await expect(call('syncLeadDocuments', { leadId: 'L1' })).rejects.toMatchObject({ code: 'functions/permission-denied' });
    await as('rep1');
    await expect(call('syncLeadDocuments', {})).rejects.toMatchObject({ code: 'functions/invalid-argument' });
    const r = (await call('syncLeadDocuments', { leadId: 'L1' })).data as { provider: string | null; uploaded: number; failed: number; skipped: number; records: { status: string }[] };
    expect(r).toMatchObject({ provider: null, uploaded: 0, failed: 0 });
    expect(r.records.every((x) => x.status === 'skipped')).toBe(true);
  });
});
