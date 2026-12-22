import { demoWorld, fixedClock, surveyFor } from './helpers';
import { nextActions, teamAttention } from '../../src/domain/actions';
import type { Followup, Lead, Member, Task } from '../../src/domain/types';

const lead = (id: string, owner: string, status: Lead['status'], updated: string) => ({ id, customer_name: `Khách ${id}`, owner_uid: owner, status, updated_at: updated }) as unknown as Lead;
const fu = (id: string, leadId: string, due: string, status: Followup['status'] = 'scheduled') => ({ id, lead_id: leadId, status, due_local_date: due, due_at: `${due}T02:00:00.000Z` }) as unknown as Followup;
const NOW = '2026-12-22T03:00:00.000Z'; // 10:00 in Asia/Ho_Chi_Minh, 22 Dec

describe('next actions and team attention (pure)', () => {
  const leads = [lead('A', 'r1', 'quoted', '2026-12-20T00:00:00Z'), lead('B', 'r1', 'new', '2026-12-21T00:00:00Z'), lead('C', 'r1', 'qualified', '2026-12-01T00:00:00Z'), lead('D', 'r1', 'surveyed', '2026-12-21T00:00:00Z'), lead('E', 'r1', 'won', '2026-12-01T00:00:00Z'), lead('F', 'r2', 'negotiating', '2026-12-21T00:00:00Z')];
  const fus = new Map<string, Followup[]>([['C', [fu('c1', 'C', '2026-12-30')]], ['D', [fu('d1', 'D', '2026-12-19'), fu('d0', 'D', '2026-12-10', 'done')]], ['F', [fu('f1', 'F', '2026-12-22')]]]);
  it('one most-urgent action per open lead, overdue first, closed leads ignored', () => {
    const a = nextActions(leads, fus, NOW);
    expect(a.map((x) => [x.lead_id, x.kind])).toEqual([['D', 'followup_overdue'], ['F', 'followup_today'], ['A', 'quoted_no_next_step'], ['B', 'no_next_step'], ['C', 'stale']]);
    expect(a.find((x) => x.lead_id === 'C')!.days_idle).toBe(21);
  });
  it('team view ranks the rep who needs help first and counts overdue tasks', () => {
    const members = [{ uid: 'r1', display_name: 'An', role: 'sales', active: true }, { uid: 'r2', display_name: 'Bình', role: 'sales', active: true }, { uid: 'eng', display_name: 'Eng', role: 'engineer', active: true }] as Member[];
    const tasks = [{ assignee_uid: 'r2', status: 'open', due_local_date: '2026-12-20' }] as Task[];
    const r = teamAttention(members, leads, fus, tasks, NOW);
    expect(r.map((x) => x.uid)).toEqual(['r1', 'r2']);
    expect(r[0]).toMatchObject({ open_leads: 4, overdue_followups: 1, no_next_step: 2, stale: 1, overdue_tasks: 0 });
    expect(r[1]).toMatchObject({ open_leads: 1, overdue_followups: 0, overdue_tasks: 1 });
  });
});

describe('workflow automation in the service', () => {
  it('issuing a quote books the 3-day call-back automatically, once', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    const l = await s.createLead({ customer_name: 'Đinh Văn Tự Động', phone: '0919 000 601' }, { acknowledgedDuplicates: true, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
    expect((await s.myNextActions()).find((a) => a.lead_id === l.id)!.kind).toBe('no_next_step');
    await s.saveSurvey(surveyFor(l.id, 'demo-sales-1', w.clock.now()));
    await s.issueQuote(l.id, 30);
    await s.issueQuote(l.id, 30);
    const fus = await s.listFollowups(l.id);
    expect(fus).toHaveLength(1);
    expect(fus[0]).toMatchObject({ status: 'scheduled', kind: 'routine', offset_days: 3, due_local_date: '2026-12-25' });
    expect(fus[0]!.note).toMatch(/^Auto: call back about quote SAE-/);
    expect((await s.myNextActions()).some((a) => a.lead_id === l.id)).toBe(false);
  });
  it('the team lead nudges a rep with one tap: a high-priority task due tomorrow listing the customers to update', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    for (const [n, p] of [['Mai Văn Một', '0919 000 701'], ['Mai Văn Hai', '0919 000 702']] as const) await s.createLead({ customer_name: n, phone: p }, { acknowledgedDuplicates: true, consent: null });
    const csmo = w.as('demo-csmo', 'manager');
    const team = await csmo.teamAttention();
    expect(team[0]).toMatchObject({ uid: 'demo-sales-1', no_next_step: 2 });
    await expect(s.teamAttention()).rejects.toThrow(/Only managers/);
    await expect(s.nudgeRep('demo-sales-1')).rejects.toThrow(/Only managers/);
    const task = (await csmo.nudgeRep('demo-sales-1'))!;
    expect(task).toMatchObject({ assignee_uid: 'demo-sales-1', priority: 'high', due_local_date: '2026-12-23' });
    expect(task.checklist.map((c) => (typeof c === 'string' ? c : (c as { text: string }).text)).sort()).toEqual(['Mai Văn Hai: no next step', 'Mai Văn Một: no next step']);
    expect((await s.inbox()).notifications.some((n) => n.kind === 'task_assigned')).toBe(true);
    expect(await csmo.nudgeRep('demo-sales-2')).toBeNull();
  });
  it('a nudge also lists the rep\'s overdue tasks, even when every customer has a next step', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const csmo = w.as('demo-csmo', 'manager');
    await csmo.createTask({ title: 'Gửi hồ sơ năng lực', assignee_uid: 'demo-sales-2', due_local_date: '2026-12-20', priority: 'normal', lead_id: null, checklist: [] });
    expect((await csmo.teamAttention()).find((r) => r.uid === 'demo-sales-2')).toMatchObject({ overdue_tasks: 1 });
    const task = (await csmo.nudgeRep('demo-sales-2'))!;
    expect(task.title).toBe('Finish 1 overdue task(s)');
    expect(task.checklist.map((c) => (typeof c === 'string' ? c : (c as { text: string }).text))).toEqual(['Overdue task “Gửi hồ sơ năng lực” (due 2026-12-20)']);
  });
});

describe('one-tap call logging', () => {
  it('completing a due call-back and booking the next one leaves the customer off today\'s list', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    const l = await s.createLead({ customer_name: 'Hà Văn Gọi', phone: '0919 000 801' }, { acknowledgedDuplicates: true, consent: null });
    const f = await s.scheduleFollowup(l.id, { kind: 'custom', date: '2026-12-22' }, 'call');
    expect((await s.myNextActions()).find((a) => a.lead_id === l.id)!.kind).toBe('followup_today');
    await s.completeFollowup(l.id, f.id, 'Called (logged from To do today)');
    await s.scheduleFollowup(l.id, { kind: 'routine', offsetDays: 3 }, 'quick');
    expect((await s.myNextActions()).some((a) => a.lead_id === l.id)).toBe(false);
    expect((await s.listActivities(l.id)).some((a) => a.kind === 'followup_done')).toBe(true);
  });
});
