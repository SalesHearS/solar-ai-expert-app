import { demoWorld, fixedClock } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';
import { bucketByDue, computeKpis, filterLeads, furthestStage, kpisByRep, pipelineBoard } from '../../src/domain/crm';
import { dispatchOutbox, notify, parseMentions, redactText, SimulatedAdapter, type NotificationRoutes, type OutboxMessage } from '../../src/domain/notify';
import { LocalStore } from '../../src/data/store';
import type { Lead } from '../../src/domain/types';

const consent = (by: string, at: string) => ({ given: true, purpose_text: 'x', method: 'written' as const, recorded_at: at, recorded_by: by });
const tp = `tenants/${DEMO_TENANT}`;

async function world() {
  const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
  const sales = w.as('demo-sales-1', 'sales');
  const sales2 = w.as('demo-sales-2', 'sales');
  const mgr = w.as('demo-manager', 'manager');
  const eng = w.as('demo-engineer', 'engineer');
  return { ...w, sales, sales2, mgr, eng };
}

describe('mentions and redaction', () => {
  const members = [
    { uid: 'u1', display_name: 'Nguyễn Văn An', email: 'an.nguyen@x.vn', active: true },
    { uid: 'u2', display_name: 'Demo Engineer', email: 'eng@x.vn', active: true },
    { uid: 'u3', display_name: 'Old Staff', email: 'old@x.vn', active: false },
  ];
  it('resolves @full name, @first name and @email handle, accent-insensitively; ignores inactive and e-mail addresses', () => {
    expect(parseMentions('cc @Nguyen Van An please', members)).toEqual(['u1']);
    expect(parseMentions('@demo engineer check roof', members)).toEqual(['u2']);
    expect(parseMentions('@eng and @an.nguyen', members)).toEqual(['u1', 'u2']);
    expect(parseMentions('mail old@x.vn and @old', members)).toEqual([]);
    expect(parseMentions('price is 5@10', members)).toEqual([]);
  });
  it('masks phone numbers and e-mail addresses before text can leave the app', () => {
    expect(redactText('Call 0901 234 567 or mail a.b@c.vn, 12 panels')).toBe('Call [phone] or mail [email], 12 panels');
  });
});

describe('notification outbox and simulated channels', () => {
  const routes: NotificationRoutes = {
    telegram: { enabled: true, simulated: true, project_chats: { '*': 'SIM-TG-DEFAULT', L1: 'SIM-TG-L1' }, kinds: ['quote_issued', 'task_assigned'] },
    zalo: { enabled: true, simulated: true, sales_group_id: 'SIM-ZALO-SALES', kinds: ['quote_issued'] },
  };
  it('is idempotent per event, skips the actor, and routes per project chat', async () => {
    const store = new LocalStore('t', null);
    const e = { kind: 'quote_issued' as const, eventKey: 'L1:v1', recipients: ['a', 'b', 'a'], actor_uid: 'b', title: 'Quote', body: 'phone 0901234567', lead_id: 'L1' };
    const r1 = await notify(store, 'T', e, '2026-12-21T03:00:00Z', routes);
    const r2 = await notify(store, 'T', e, '2026-12-21T03:05:00Z', routes);
    expect(r1).toEqual({ inApp: 1, outbox: 2, duplicates: 0 });
    expect(r2).toEqual({ inApp: 0, outbox: 0, duplicates: 3 });
    const out = await store.list<OutboxMessage>('tenants/T/outbox');
    expect(out.map((m) => m.destination).sort()).toEqual(['SIM-TG-L1', 'SIM-ZALO-SALES']);
    expect(out.every((m) => !m.text.includes('0901234567'))).toBe(true);
  });
  it('enqueues nothing external when channels are disabled (the default)', async () => {
    const store = new LocalStore('t', null);
    const r = await notify(store, 'T', { kind: 'quote_issued', eventKey: 'x', recipients: ['a'], title: 't', body: 'b' }, '2026-12-21T03:00:00Z');
    expect(r.outbox).toBe(0);
  });
  it('dispatches once, retries transient failures, and never re-sends', async () => {
    const store = new LocalStore('t', null);
    await notify(store, 'T', { kind: 'quote_issued', eventKey: 'L2:v1', recipients: [], title: 'Q', body: 'B', lead_id: 'L2' }, '2026-12-21T03:00:00Z', routes);
    const tg = new SimulatedAdapter('telegram');
    const zl = new SimulatedAdapter('zalo');
    tg.failNext = 1;
    const a = await dispatchOutbox(store, 'T', [tg, zl], '2026-12-21T03:01:00Z');
    expect(a).toEqual({ sent: 1, failed: 0, retried: 1, skipped: 0 });
    const b = await dispatchOutbox(store, 'T', [tg, zl], '2026-12-21T03:02:00Z');
    expect(b.sent).toBe(1);
    const c = await dispatchOutbox(store, 'T', [tg, zl], '2026-12-21T03:03:00Z');
    expect(c).toEqual({ sent: 0, failed: 0, retried: 0, skipped: 0 });
    expect(tg.sent).toHaveLength(1);
    expect(zl.sent).toHaveLength(1);
    expect(tg.sent[0]!.destination).toBe('SIM-TG-DEFAULT');
  });
  it('marks messages skipped when no adapter is configured, and gives up after max attempts', async () => {
    const store = new LocalStore('t', null);
    await notify(store, 'T', { kind: 'quote_issued', eventKey: 'L3', recipients: [], title: 'Q', body: 'B' }, '2026-12-21T03:00:00Z', routes);
    const tg = new SimulatedAdapter('telegram');
    tg.failNext = 5;
    for (let i = 0; i < 3; i++) await dispatchOutbox(store, 'T', [tg], '2026-12-21T03:01:00Z');
    const out = await store.list<OutboxMessage>('tenants/T/outbox');
    expect(out.find((m) => m.channel === 'zalo')!.status).toBe('skipped');
    expect(out.find((m) => m.channel === 'telegram')!.status).toBe('failed');
    expect(out.find((m) => m.channel === 'telegram')!.attempts).toBe(3);
  });
});

describe('internal collaboration', () => {
  it('assigning a task notifies the assignee; hand-over needs a note, resets to open, notifies and is audited', async () => {
    const { sales, mgr, eng, store } = await world();
    const t = await mgr.createTask({ title: 'Check roof structure', assignee_uid: 'demo-sales-1', due_local_date: '2026-12-22', priority: 'high', lead_id: null, checklist: [] });
    expect((await sales.inbox()).notifications.some((n) => n.kind === 'task_assigned' && n.task_id === t.id)).toBe(true);
    await sales.moveTask(t.id, 'in_progress', null);
    await expect(sales.reassignTask(t.id, 'demo-engineer', '')).rejects.toThrow();
    await sales.reassignTask(t.id, 'demo-engineer', 'Needs an engineer on site');
    const after = await store.get<{ assignee_uid: string; status: string }>(`${tp}/tasks/${t.id}`);
    expect(after).toMatchObject({ assignee_uid: 'demo-engineer', status: 'open' });
    const comments = await eng.listTaskComments(t.id);
    expect(comments.some((c) => c.kind === 'handoff' && c.body.includes('Needs an engineer'))).toBe(true);
    expect((await eng.inbox()).notifications.some((n) => n.kind === 'task_assigned')).toBe(true);
    expect((await mgr.listAudit()).some((a) => a.action === 'task.reassign')).toBe(true);
    // the previous assignee is no longer a participant and cannot comment
    await expect(sales.addTaskComment(t.id, 'still here?')).rejects.toThrow(/not accessible/);
  });
  it('comments with @mentions notify the mentioned member and the other participant', async () => {
    const { sales, mgr, eng } = await world();
    const t = await mgr.createTask({ title: 'Prepare BOM', assignee_uid: 'demo-sales-1', due_local_date: '2026-12-23', priority: 'normal', lead_id: null, checklist: [] });
    await sales.addTaskComment(t.id, 'Started; @Demo Engineer and @Demo Manager can you confirm the inverter?');
    // the engineer cannot open this task, so is not notified (hand the task over or create one to bring them in)
    expect((await eng.inbox()).notifications.some((n) => n.task_id === t.id)).toBe(false);
    const mn = (await mgr.inbox()).notifications.filter((n) => n.task_id === t.id && n.kind !== 'task_assigned');
    expect(mn.map((n) => n.kind)).toEqual(['mention']);
  });
  it('lead notes with @mentions notify only members who can see the lead', async () => {
    const { sales, mgr, sales2 } = await world();
    const lead = await sales.createLead({ customer_name: 'Trần Văn Bình', phone: '0912 000 111' }, { acknowledgedDuplicates: true, consent: consent('demo-sales-1', '2026-12-21T03:00:00Z') });
    await sales.addActivity(lead.id, 'note', 'Roof is ready, @Demo Manager and @Demo Sales Binh FYI', true, { resolveMentions: true });
    expect((await mgr.inbox()).notifications.some((n) => n.kind === 'mention' && n.lead_id === lead.id)).toBe(true);
    expect((await sales2.inbox()).notifications.some((n) => n.kind === 'mention')).toBe(false);
  });
  it('lead reassignment is recorded on the timeline and notifies the new owner', async () => {
    const { sales, mgr, sales2 } = await world();
    const lead = await sales.createLead({ customer_name: 'Lê Thị Cúc', phone: '0913 000 222' }, { acknowledgedDuplicates: true, consent: consent('demo-sales-1', '2026-12-21T03:00:00Z') });
    await mgr.reassign(lead.id, 'demo-sales-2', ['demo-engineer']);
    expect((await sales2.inbox()).notifications.some((n) => n.kind === 'lead_assigned' && n.lead_id === lead.id)).toBe(true);
    expect((await sales2.listActivities(lead.id)).some((a) => a.kind === 'assignment')).toBe(true);
  });
});

describe('pipeline, filters and KPIs', () => {
  it('builds the board, filters accent-insensitively and computes funnel, win rate and quoted value', async () => {
    const { sales, sales2, mgr, store, clock } = await world();
    const mk = async (svc: typeof sales, name: string, phone: string, source: string) => svc.createLead({ customer_name: name, phone, lead_source: source }, { acknowledgedDuplicates: true, consent: consent('x', clock.now()) });
    const a = await mk(sales, 'Nguyễn Thị Hoa', '0901 111 222', 'Facebook');
    const b = await mk(sales, 'Phạm Minh Đức', '0902 333 444', 'Referral');
    const c = await mk(sales2, 'Hoàng Lan', '0903 555 666', 'Facebook');
    await sales.changeStatus(a.id, 'qualified', null);
    await sales.changeStatus(a.id, 'surveyed', null);
    await sales.changeStatus(a.id, 'quoted', null);
    await sales.changeStatus(a.id, 'won', null);
    await sales.changeStatus(b.id, 'qualified', null);
    await sales.changeStatus(b.id, 'lost', 'Chose a competitor');
    await store.set(`${tp}/quotes/${a.id}`, { id: a.id, tenant_id: DEMO_TENANT, lead_id: a.id, owner_uid: 'demo-sales-1', assignee_uids: [], latest_version: 1, latest_hash: 'h', latest_report_id: 'R', demo: true, updated_at: clock.now(), latest_value_vnd: 100_000_000 });
    await sales2.scheduleFollowup(c.id, { kind: 'routine', offsetDays: 3 }, 'call back');
    const d = await mgr.crmData();
    const kp = computeKpis(d.leads, d.quotes, d.followups, d.tasks, clock.now());
    expect(kp.leads).toBe(3);
    expect(kp.won).toBe(1);
    expect(kp.lost).toBe(1);
    expect(kp.winRatePct).toBe(0.5);
    expect(kp.quotedValueVnd).toBe(100_000_000);
    expect(kp.wonValueVnd).toBe(100_000_000);
    expect(kp.overdueFollowups + kp.dueTodayFollowups).toBe(0); // the 3-day follow-up is in the future
    expect(computeKpis(d.leads, d.quotes, d.followups, d.tasks, '2026-12-30T03:00:00Z').overdueFollowups).toBe(1);
    expect(kp.funnel.find((f) => f.stage === 'qualified')!.reached).toBe(2); // the lost lead had reached qualified
    expect(kp.funnel.find((f) => f.stage === 'won')!.reached).toBe(1);
    expect(kp.stageConversion.find((s) => s.to === 'qualified')!.pct).toBeCloseTo(2 / 3, 9);
    const board = pipelineBoard(d.leads, d.quotes, d.followupsByLead, d.members, clock.now());
    expect(board.find((col) => col.status === 'won')!.valueVnd).toBe(100_000_000);
    expect(board.reduce((s, col) => s + col.count, 0)).toBe(3);
    expect(filterLeads(d.leads, { q: 'duc' }).map((l) => l.id)).toEqual([b.id]);
    expect(filterLeads(d.leads, { q: '0903 555' }).map((l) => l.id)).toEqual([c.id]);
    expect(filterLeads(d.leads, { source: 'facebook' })).toHaveLength(2);
    expect(filterLeads(d.leads, { ownerUid: 'demo-sales-2' }).map((l) => l.id)).toEqual([c.id]);
    const reps = kpisByRep(d.members, d.leads, d.quotes, d.followups, d.tasks, clock.now());
    expect(reps[0]!.uid).toBe('demo-sales-1');
    expect(reps.find((r) => r.uid === 'demo-sales-2')!.kpis.leads).toBe(1);
    // a sales rep only sees their own leads in the CRM data
    expect((await sales2.crmData()).leads.map((l) => l.id)).toEqual([c.id]);
  });
  it('status history drives the furthest stage, and due buckets use local dates', () => {
    const l = { status: 'lost', status_history: [{ status: 'new', at: '', by: '' }, { status: 'quoted', at: '', by: '' }, { status: 'lost', at: '', by: '' }] } as unknown as Lead;
    expect(furthestStage(l)).toBe('quoted');
    // 2026-12-21T17:30Z is already 22 Dec in Asia/Ho_Chi_Minh
    const b = bucketByDue(['2026-12-21', '2026-12-22', '2026-12-25', '2027-02-01'], (x) => x, '2026-12-21T17:30:00Z');
    expect(b).toEqual({ overdue: ['2026-12-21'], today: ['2026-12-22'], next7: ['2026-12-25'], later: ['2027-02-01'] });
  });
});

describe('DEMO sample pipeline', () => {
  it('creates sample leads in every stage with real issued quotes, once, and simulated channel messages', async () => {
    const { store, clock, mgr } = await world();
    const { seedSamplePipeline } = await import('../../src/data/demoSeed');
    expect(await seedSamplePipeline(store, clock.now)).toBe(8);
    expect(await seedSamplePipeline(store, clock.now)).toBe(0);
    const d = await mgr.crmData();
    const kp = computeKpis(d.leads, d.quotes, d.followups, d.tasks, clock.now());
    expect(kp.leads).toBe(8);
    expect(kp.quotedLeads).toBe(3);
    expect(kp.quotedValueVnd).toBeGreaterThan(0);
    expect(kp.won).toBe(1);
    expect(kp.lost).toBe(1);
    expect(d.leads.every((l) => l.customer_name.endsWith('(sample)'))).toBe(true);
    const out = await mgr.listOutbox();
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((m) => m.simulated && m.destination.startsWith('SIMULATED-'))).toBe(true);
    const r = await mgr.dispatchOutbox();
    expect(r.sent).toBe(out.length);
    expect((await mgr.listOutbox()).every((m) => m.status === 'sent')).toBe(true);
  });
});
