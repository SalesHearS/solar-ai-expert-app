import { demoWorld, fixedClock } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';

const tp = `tenants/${DEMO_TENANT}`;

describe('manager moves a person\'s work', () => {
  it('moves open leads (owner and helper roles) and open tasks, leaves closed and dispute-frozen items, audits and notifies', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const s1 = w.as('demo-sales-1', 'sales');
    const mgr = w.as('demo-manager', 'manager');
    const a = await s1.createLead({ customer_name: 'Ngô Văn An', phone: '0919 000 101' }, { acknowledgedDuplicates: true, consent: null });
    const b = await s1.createLead({ customer_name: 'Ngô Văn Bình', phone: '0919 000 102' }, { acknowledgedDuplicates: true, consent: null });
    const c = await s1.createLead({ customer_name: 'Ngô Văn Cường', phone: '0919 000 103' }, { acknowledgedDuplicates: true, consent: null });
    await s1.changeStatus(c.id, 'disqualified', 'Not the decision maker');
    // demo-sales-1 helps on a lead owned by the engineer-led team
    const helper = await w.as('demo-sales-2', 'sales').createLead({ customer_name: 'Đặng Thị Dung', phone: '0919 000 104' }, { acknowledgedDuplicates: true, consent: null });
    await mgr.reassign(helper.id, 'demo-sales-2', ['demo-sales-1']);
    const t1 = await mgr.createTask({ title: 'Call back about inverter brand', assignee_uid: 'demo-sales-1', due_local_date: '2026-12-23', priority: 'normal', lead_id: a.id, checklist: [] });
    const t2 = await mgr.createTask({ title: 'Collect roof photos', assignee_uid: 'demo-sales-1', due_local_date: '2026-12-24', priority: 'normal', lead_id: b.id, checklist: [] });
    // a dispute on lead b freezes it
    await s1.raiseDispute({ type: 'lead', id: b.id }, 'Ownership was changed without telling me');

    await expect(w.as('demo-sales-2', 'sales').reassignAllFrom('demo-sales-1', 'demo-sales-2', 'leaving')).rejects.toThrow(/Only managers/);
    await expect(mgr.reassignAllFrom('demo-sales-1', 'demo-sales-1', 'leaving')).rejects.toThrow(/different person/);
    const pre = await mgr.workloadOf('demo-sales-1');
    expect(pre.leads.map((l) => l.customer_name).sort()).toEqual(['Ngô Văn An', 'Đặng Thị Dung']);
    expect(pre.tasks.map((t) => t.title).sort()).toEqual(['Call back about inverter brand', 'Collect roof photos']);
    expect(pre.frozen).toEqual([{ type: 'lead', id: b.id, title: 'Ngô Văn Bình' }]);

    const r = await mgr.reassignAllFrom('demo-sales-1', 'demo-sales-2', 'An is on leave until January');
    expect(r).toEqual({ leadsMoved: 2, tasksMoved: 2, skippedFrozen: 1 });
    expect((await mgr.getLead(a.id))!.owner_uid).toBe('demo-sales-2');
    const h = (await mgr.getLead(helper.id))!;
    expect(h.owner_uid).toBe('demo-sales-2');
    expect(h.assignee_uids).toEqual([]); // the receiver already owns it, so no duplicate helper entry
    expect((await mgr.getLead(b.id))!.owner_uid).toBe('demo-sales-1'); // frozen
    expect((await mgr.getLead(c.id))!.owner_uid).toBe('demo-sales-1'); // closed
    for (const id of [t1.id, t2.id]) expect((await w.store.get<{ assignee_uid: string }>(`${tp}/tasks/${id}`))!.assignee_uid).toBe('demo-sales-2');
    const audit = await w.store.list<{ action: string; reason: string | null }>(`${tp}/audit_events`);
    expect(audit.find((e) => e.action === 'work.reassign_all')!.reason).toBe('An is on leave until January');
    const inbox = await w.as('demo-sales-2', 'sales').inbox();
    expect(inbox.notifications.filter((n) => n.kind === 'task_assigned' || n.kind === 'lead_assigned').length).toBeGreaterThanOrEqual(3);
  });
});
