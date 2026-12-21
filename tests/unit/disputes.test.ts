import { demoWorld, fixedClock } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';
import { appeal, assignReviewer, decide, openDispute, verifyEvidence, DisputeError } from '../../src/domain/disputes';

const tp = `tenants/${DEMO_TENANT}`;

describe('dispute workflow (domain)', () => {
  const base = () => openDispute({ id: 'D', tenant_id: 'T', subject: { type: 'task', id: 'X', title: 't' }, parties: ['a', 'b'], raised_by: 'a', reason: 'The evidence was ignored', evidence: { z: 1, a: [2, 3] }, now: '2026-12-21T03:00:00Z' });
  it('freezes evidence with a verifiable hash and refuses short reasons or outsiders', async () => {
    const d = await base();
    expect(d.evidence_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyEvidence(d)).toBe(true);
    expect(await verifyEvidence({ ...d, frozen_evidence: { z: 2, a: [2, 3] } })).toBe(false);
    await expect(openDispute({ id: 'D', tenant_id: 'T', subject: d.subject, parties: ['a'], raised_by: 'a', reason: 'short', evidence: {}, now: '' })).rejects.toThrow(DisputeError);
    await expect(openDispute({ id: 'D', tenant_id: 'T', subject: d.subject, parties: ['a'], raised_by: 'q', reason: 'long enough reason', evidence: {}, now: '' })).rejects.toThrow(/party/);
  });
  it('requires an independent reviewer, only the reviewer decides, one appeal within 7 days by a party, a different appeal reviewer', async () => {
    let d = await base();
    const mgr = { uid: 'm', role: 'manager' as const };
    expect(() => assignReviewer(d, 'a', mgr, '2026-12-21T04:00:00Z')).toThrow(/independent/);
    expect(() => assignReviewer(d, 'r1', { uid: 'a', role: 'sales' }, '2026-12-21T04:00:00Z')).toThrow(/manager/);
    d = { ...d, ...assignReviewer(d, 'r1', mgr, '2026-12-21T04:00:00Z') };
    expect(d.status).toBe('under_review');
    expect(() => decide(d, 'upheld', 'Reasoning is long enough', { uid: 'm' }, '2026-12-21T05:00:00Z')).toThrow(/assigned reviewer/);
    d = { ...d, ...decide(d, 'rejected', 'Evidence shows the task was done', { uid: 'r1' }, '2026-12-21T05:00:00Z') };
    expect(d.status).toBe('decided');
    expect(() => appeal(d, 'I have new photos to show', { uid: 'z' }, '2026-12-22T05:00:00Z')).toThrow(/party/);
    expect(() => appeal(d, 'I have new photos to show', { uid: 'a' }, '2026-12-29T05:00:01Z')).toThrow(/window/);
    d = { ...d, ...appeal(d, 'I have new photos to show', { uid: 'a' }, '2026-12-23T05:00:00Z') };
    expect(() => appeal(d, 'again and again please', { uid: 'a' }, '2026-12-23T06:00:00Z')).toThrow(/only once/);
    expect(() => assignReviewer(d, 'r1', mgr, '2026-12-23T07:00:00Z')).toThrow(/different reviewer/);
    d = { ...d, ...assignReviewer(d, 'r2', mgr, '2026-12-23T07:00:00Z') };
    d = { ...d, ...decide(d, 'upheld', 'New photos prove the claim', { uid: 'r2' }, '2026-12-24T07:00:00Z') };
    expect(d.status).toBe('closed');
    expect(d.history.map((h) => h.action)).toEqual(['opened', 'reviewer_assigned', 'decided:rejected', 'appealed', 'appeal_reviewer_assigned', 'appeal_decided:upheld']);
  });
});

describe('dispute workflow (service, DEMO)', () => {
  it('freezes the task while open, notifies managers, reviewer and parties, and unfreezes on close', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const mgr = w.as('demo-manager', 'manager');
    const sales = w.as('demo-sales-1', 'sales');
    const eng = w.as('demo-engineer', 'engineer');
    const t = await mgr.createTask({ title: 'Install monitoring', assignee_uid: 'demo-sales-1', due_local_date: '2026-12-22', priority: 'normal', lead_id: null, checklist: [] });
    await sales.moveTask(t.id, 'in_progress', null);
    await sales.addEvidence(t.id, 'Photo of installed meter');
    await sales.moveTask(t.id, 'submitted', null);
    await mgr.moveTask(t.id, 'rejected', 'Photo is blurry');
    const d = await sales.raiseDispute({ type: 'task', id: t.id }, 'The photo is clear, see the second angle');
    await expect(sales.moveTask(t.id, 'in_progress', null)).rejects.toThrow(/frozen/);
    await expect(sales.raiseDispute({ type: 'task', id: t.id }, 'Another dispute on the same task')).rejects.toThrow(/already open/);
    expect((await mgr.inbox()).notifications.some((n) => n.kind === 'dispute' && n.title?.startsWith('Dispute raised'))).toBe(true);
    await expect(mgr.assignDisputeReviewer(d.id, 'demo-sales-1')).rejects.toThrow(/independent/);
    await mgr.assignDisputeReviewer(d.id, 'demo-engineer');
    expect((await eng.inbox()).notifications.some((n) => n.kind === 'dispute' && n.title?.includes('reviewer'))).toBe(true);
    expect((await eng.listDisputes()).map((x) => x.id)).toEqual([d.id]);
    await eng.decideDispute(d.id, 'upheld', 'Second angle shows the meter clearly');
    expect((await sales.inbox()).notifications.some((n) => n.title?.startsWith('Dispute decided'))).toBe(true);
    await mgr.closeDispute(d.id);
    expect((await w.store.get<{ dispute_id: string | null }>(`${tp}/tasks/${t.id}`))!.dispute_id).toBeNull();
    await sales.moveTask(t.id, 'in_progress', null);
    expect((await mgr.listAudit()).filter((a) => a.action.startsWith('dispute.')).map((a) => a.action)).toEqual(expect.arrayContaining(['dispute.open', 'dispute.assign', 'dispute.decide', 'dispute.close']));
    // another sales rep is not a party and cannot see the case
    expect(await w.as('demo-sales-2', 'sales').listDisputes()).toEqual([]);
  });
  it('freezes the status and ownership of a lead while a case is open', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const sales = w.as('demo-sales-1', 'sales');
    const mgr = w.as('demo-manager', 'manager');
    const lead = await sales.createLead({ customer_name: 'Đỗ Văn Nam', phone: '0914 000 333' }, { acknowledgedDuplicates: true, consent: null });
    const d = await sales.raiseDispute({ type: 'lead', id: lead.id }, 'Lead was taken by another rep unfairly');
    await expect(sales.changeStatus(lead.id, 'qualified', null)).rejects.toThrow(/frozen/);
    await expect(mgr.reassign(lead.id, 'demo-sales-2', [])).rejects.toThrow(/frozen/);
    expect(d.frozen_evidence).toMatchObject({ lead: { id: lead.id, status: 'new' } });
  });
});
