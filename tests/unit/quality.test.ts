import { describe, expect, it } from 'vitest';
import { demoWorld } from './helpers';
import { qualityKpis } from '../../src/domain/quality';

describe('quality: issues, corrective action, verification, feedback', () => {
  it('runs a complaint from report to verified close, four-eyes', async () => {
    const { as } = await demoWorld();
    const sales = as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Khách A', phone: '0901 111 222', address: 'Q1' }, { acknowledgedDuplicates: false, consent: null });
    const i = await sales.raiseQualityIssue({ kind: 'complaint', severity: 'high', title: 'Sai biểu giá', description: 'Báo giá dùng nhầm biểu giá sinh hoạt', lead_id: lead.id, owner_uid: 'demo-manager', due_local_date: '2026-12-23' });
    await expect(sales.recordQualityAction(i.id, 'root cause x', 'action x')).rejects.toThrow(/owner or a manager/);
    const mgr = as('demo-manager', 'manager');
    await mgr.recordQualityAction(i.id, 'Survey did not ask the building use', 'Survey now asks building use before tariff');
    await expect(mgr.verifyQualityAction(i.id, true, 'checked 5 quotes')).rejects.toThrow(/Someone other/);
    const csmo = as('demo-csmo', 'manager');
    await csmo.verifyQualityAction(i.id, false, 'still wrong on 1 quote');
    expect((await csmo.listQualityIssues())[0]!.status).toBe('open');
    await mgr.recordQualityAction(i.id, 'Tariff list showed wholesale items', 'Wholesale tariffs hidden from survey');
    await csmo.verifyQualityAction(i.id, true, 'next 5 quotes correct');
    const done = (await csmo.listQualityIssues())[0]!;
    expect(done.status).toBe('closed');
    expect(done.history.map((h) => h.action)).toEqual(['raised', 'action_recorded', 'verified_not_effective', 'action_recorded', 'verified_effective']);
    expect((await sales.listActivities(lead.id)).some((a) => /Quality issue raised/.test(a.summary))).toBe(true);
  });
  it('records customer satisfaction and computes KPIs', async () => {
    const { as } = await demoWorld();
    const sales = as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Khách B', phone: '0902 222 333', address: 'Q3' }, { acknowledgedDuplicates: false, consent: null });
    await expect(sales.addFeedback(lead.id, 'quote', 6, '')).rejects.toThrow(/1 to 5/);
    await sales.addFeedback(lead.id, 'quote', 5, 'rõ ràng');
    await sales.addFeedback(lead.id, 'installation', 3, '');
    const k = qualityKpis(await sales.listQualityIssues(), await sales.listFeedback(), '2026-12-22');
    expect(k).toMatchObject({ feedbackCount: 2, avgScore: 4, satisfiedPct: 50, open: 0 });
  });
});

describe('suppliers and management review', () => {
  it('evaluates a supplier with history, and blocks sales from doing it', async () => {
    const { as } = await demoWorld();
    await expect(as('demo-sales-1', 'sales').saveSupplierEvaluation({ id: null, name: 'X', category: 'equipment', scope: '', status: 'approved', scores: { quality: 5, delivery: 5, price: 5, documents: 5 }, note: '', next_review_local_date: '2027-06-01' })).rejects.toThrow(/Only the CFO/);
    const cfo = as('demo-cfo', 'cfo');
    await cfo.saveSupplierEvaluation({ id: null, name: 'Khung Thép A', category: 'installation', scope: 'khung mạ kẽm', status: 'conditional', scores: { quality: 4, delivery: 3, price: 4, documents: 2 }, note: 'thiếu CO/CQ', next_review_local_date: '2027-06-01' });
    const s = (await cfo.listSuppliers())[0]!;
    await cfo.saveSupplierEvaluation({ id: s.id, name: s.name, category: s.category, scope: s.scope, status: 'approved', scores: { quality: 4, delivery: 4, price: 4, documents: 4 }, note: 'đã bổ sung CO/CQ', next_review_local_date: '2027-12-01' });
    const s2 = (await cfo.listSuppliers())[0]!;
    expect(s2.status).toBe('approved');
    expect(s2.history.map((h) => h.status)).toEqual(['conditional', 'approved']);
  });
  it('freezes figures in a management review and opens improvement items', async () => {
    const { as } = await demoWorld();
    const mgr = as('demo-manager', 'manager');
    const r = await mgr.recordManagementReview({ held_on: '2026-12-22', attendees: 'Anh Cường, CFO, CSMO', conclusions: 'Pipeline small; tariffs still unconfirmed.', actions: [{ title: 'CFO confirms EVN tariffs', owner_uid: 'demo-cfo', due_local_date: '2026-12-26' }, { title: '', owner_uid: 'demo-cfo', due_local_date: '2026-12-26' }] });
    expect(r.action_issue_ids).toHaveLength(1);
    expect(r.inputs).toHaveProperty('satisfaction_avg');
    expect((await mgr.listQualityIssues()).find((i) => i.id === r.action_issue_ids[0])!.kind).toBe('improvement');
    await expect(as('demo-sales-1', 'sales').recordManagementReview({ held_on: '2026-12-22', attendees: 'x y z', conclusions: 'long enough text', actions: [] })).rejects.toThrow(/Only managers/);
  });
});

describe('training record', () => {
  it('a manager records who was trained and the result; sales cannot', async () => {
    const { as } = await demoWorld();
    await expect(as('demo-sales-1', 'sales').recordTraining({ member_uid: 'demo-sales-1', topic: 'Survey', trainer: 'Me', held_on: '2026-12-22', result: 'competent', note: '' })).rejects.toThrow(/manager or an admin/);
    const mgr = as('demo-manager', 'manager');
    await mgr.recordTraining({ member_uid: 'demo-sales-1', topic: 'Site survey and quick bills', trainer: 'CSMO', held_on: '2026-12-27', result: 'needs_practice', note: 'GPS step slow' });
    const list = await mgr.listTrainingSessions();
    expect(list[0]).toMatchObject({ member_uid: 'demo-sales-1', result: 'needs_practice' });
  });
});
