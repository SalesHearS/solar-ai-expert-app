import { findDuplicates, isPlausibleVnPhone, normalizeAddress, normalizeEmail, normalizePhoneVN } from '../../src/domain/dedup';
import { canTransition, leadInputSchema, transition, TransitionError } from '../../src/domain/leads';
import { followupsToSuppress, idempotencyKey, planDue, rebaseRoutine, runScheduler, snooze, FollowupError } from '../../src/domain/followup';
import { taskTransition, tasksToEscalate, TaskError } from '../../src/domain/tasks';
import { auditEvent, redact } from '../../src/domain/audit';
import type { Followup, Task } from '../../src/domain/types';
import { localDate, zonedTimeToUtc, addDays } from '../../src/engine/time';

describe('normalisation and duplicate detection', () => {
  it('normalises Vietnamese phone formats to one form', () => {
    for (const p of ['+84 901 234 567', '0084901234567', '84901234567', '0901-234-567', '(090) 1234 567']) expect(normalizePhoneVN(p)).toBe('0901234567');
    expect(isPlausibleVnPhone('0901234567')).toBe(true);
    expect(isPlausibleVnPhone('12345')).toBe(false);
  });
  it('normalises email and Vietnamese addresses (diacritics, abbreviations)', () => {
    expect(normalizeEmail('  An.Nguyen@Example.COM ')).toBe('an.nguyen@example.com');
    expect(normalizeAddress('12 Đường Lê Lợi, P. Bến Thành, Q. 1, TP. HCM')).toBe(normalizeAddress('12 duong le loi phuong ben thanh quan 1 thanh pho hcm'));
  });
  it('warns on same phone or similar address but does not merge', () => {
    const existing = [
      { id: 'a', phone_normalized: '0901234567', email_normalized: '', address_normalized: normalizeAddress('12 Le Loi, District 1'), customer_name: 'Nguyen Van A' },
      { id: 'b', phone_normalized: '0911111111', email_normalized: 'x@y.vn', address_normalized: normalizeAddress('99 Tran Hung Dao'), customer_name: 'Tran B' },
    ];
    const d = findDuplicates({ phone_normalized: '0901234567', email_normalized: '', address_normalized: normalizeAddress('12 Le Loi, Dist. 1'), customer_name: 'Nguyễn Văn A' }, existing);
    expect(d[0]!.lead_id).toBe('a');
    expect(d[0]!.reasons).toContain('Same phone number');
    expect(findDuplicates({ phone_normalized: '0999999999', email_normalized: '', address_normalized: 'somewhere else', customer_name: 'Z' }, existing)).toEqual([]);
  });
  it('lead input requires a name and a phone or email', () => {
    expect(leadInputSchema.safeParse({ customer_name: 'An', phone: '', email: '' }).success).toBe(false);
    expect(leadInputSchema.safeParse({ customer_name: 'An', phone: '0901234567' }).success).toBe(true);
    expect(leadInputSchema.safeParse({ customer_name: 'An', phone: '123' }).success).toBe(false);
  });
});

describe('lead status transitions', () => {
  it('disqualified and lost require a reason', () => {
    expect(() => transition({ status: 'new' }, 'disqualified', 'sales', '')).toThrow(TransitionError);
    expect(transition({ status: 'new' }, 'disqualified', 'sales', 'Roof is asbestos').disqualification_reason).toBe('Roof is asbestos');
    expect(() => transition({ status: 'quoted' }, 'lost', 'sales', null)).toThrow(TransitionError);
  });
  it('closed leads only reopen by a manager', () => {
    expect(canTransition('won', 'qualified', 'sales')).toBe(false);
    expect(canTransition('won', 'qualified', 'manager')).toBe(true);
    expect(canTransition('new', 'won', 'sales')).toBe(false);
  });
});

describe('follow-ups in Asia/Ho_Chi_Minh', () => {
  it('3/7/15/30 days use the local calendar date of the activity, due 09:00 local', () => {
    // 2026-12-21T18:30Z is already 22 Dec 01:30 in Ho Chi Minh City
    const base = '2026-12-21T18:30:00Z';
    expect(localDate(base)).toBe('2026-12-22');
    const now = '2026-12-21T18:31:00Z';
    for (const [d, date] of [[3, '2026-12-25'], [7, '2026-12-29'], [15, '2027-01-06'], [30, '2027-01-21']] as const) {
      const p = planDue(base, { kind: 'routine', offsetDays: d }, now);
      expect(p.due_local_date).toBe(date);
      expect(p.due_at).toBe(new Date(`${date}T02:00:00.000Z`).toISOString());
    }
  });
  it('custom date overrides defaults and cannot be in the past', () => {
    const p = planDue('2026-12-21T03:00:00Z', { kind: 'custom', date: '2027-02-14' }, '2026-12-21T03:00:00Z');
    expect(p).toMatchObject({ kind: 'custom', due_local_date: '2027-02-14', offset_days: null });
    expect(() => planDue('2026-12-21T03:00:00Z', { kind: 'custom', date: '2026-12-20' }, '2026-12-21T03:00:00Z')).toThrow(FollowupError);
    expect(() => planDue('2026-12-21T03:00:00Z', { kind: 'routine', offsetDays: 5 as 3 }, '2026-12-21T03:00:00Z')).toThrow(FollowupError);
  });
  it('time helpers round-trip and handle month/year boundaries', () => {
    expect(zonedTimeToUtc(2027, 1, 1, 0, 0).toISOString()).toBe('2026-12-31T17:00:00.000Z');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  const fu = (over: Partial<Followup>): Followup => ({ id: 'f1', tenant_id: 't', created_at: '', created_by: 'u', updated_at: '', updated_by: 'u', schema_version: 1, lead_id: 'L1', owner_uid: 'u', status: 'scheduled', kind: 'routine', offset_days: 3, due_local_date: '2026-12-24', due_at: '2026-12-24T02:00:00.000Z', base_activity_id: null, snoozed_from: null, note: '', ...over });

  it('re-bases routine follow-ups on a new eligible activity, keeps custom ones', () => {
    const r = rebaseRoutine([fu({}), fu({ id: 'f2', kind: 'custom', offset_days: null })], '2026-12-23T04:00:00Z', '2026-12-23T04:00:00Z');
    expect(r).toEqual([{ id: 'f1', patch: { due_local_date: '2026-12-26', due_at: '2026-12-26T02:00:00.000Z' } }]);
  });
  it('won/lost/disqualified suppress routine reminders', () => {
    for (const s of ['won', 'lost', 'disqualified'] as const) expect(followupsToSuppress({ status: s }, [fu({}), fu({ id: 'c', kind: 'custom' })])).toEqual(['f1']);
    expect(followupsToSuppress({ status: 'quoted' }, [fu({})])).toEqual([]);
  });
  it('scheduler: due items notify once; repeated runs create no duplicates; closed leads suppressed', () => {
    const list = [fu({}), fu({ id: 'f2', lead_id: 'L2' }), fu({ id: 'f3', due_at: '2027-01-01T02:00:00.000Z', due_local_date: '2027-01-01' })];
    const status = new Map([['L1', 'quoted' as const], ['L2', 'won' as const]]);
    const r1 = runScheduler('2026-12-24T03:00:00.000Z', list, status, new Set());
    expect(r1.toNotify.map((n) => n.followup_id)).toEqual(['f1']);
    expect(r1.toSuppress).toEqual(['f2']);
    const sent = new Set(r1.toNotify.map((n) => n.key));
    const r2 = runScheduler('2026-12-24T03:15:00.000Z', list, status, sent);
    expect(r2.toNotify).toEqual([]);
    expect(r2.skippedAlreadySent).toBe(1);
    // the same follow-up listed twice in one run is still notified once
    expect(runScheduler('2026-12-24T03:00:00.000Z', [fu({}), fu({})], status, new Set()).toNotify).toHaveLength(1);
    expect(idempotencyKey(fu({}))).toBe('t:followup:f1:2026-12-24');
  });
  it('snooze moves the due date and records the original', () => {
    const p = snooze(fu({}), '2026-12-30', '2026-12-24T03:00:00Z');
    expect(p).toMatchObject({ due_local_date: '2026-12-30', snoozed_from: '2026-12-24', kind: 'custom' });
  });
});

describe('task lifecycle', () => {
  const task = (over: Partial<Task> = {}): Task => ({ id: 'T', tenant_id: 't', created_at: '', created_by: 'boss', updated_at: '', updated_by: 'boss', schema_version: 1, lead_id: null, title: 'Measure roof', creator_uid: 'boss', assignee_uid: 'rep', due_local_date: '2026-12-22', priority: 'normal', status: 'open', checklist: [{ text: 'Photos', done: false }], evidence: [], acceptance_note: null, escalated: false, ...over });
  it('assignee starts; submit needs evidence and a complete checklist; creator accepts', () => {
    expect(() => taskTransition(task(), 'in_progress', 'boss', null)).toThrow(TaskError);
    expect(taskTransition(task(), 'in_progress', 'rep', null).status).toBe('in_progress');
    expect(() => taskTransition(task({ status: 'in_progress' }), 'submitted', 'rep', null)).toThrow(/evidence/);
    const withEv = task({ status: 'in_progress', evidence: [{ attachment_id: null, note: 'photo', added_by: 'rep', added_at: '' }] });
    expect(() => taskTransition(withEv, 'submitted', 'rep', null)).toThrow(/checklist/);
    const ready = { ...withEv, checklist: [{ text: 'Photos', done: true }] };
    expect(taskTransition(ready, 'submitted', 'rep', null).status).toBe('submitted');
    expect(() => taskTransition(task({ status: 'submitted', evidence: ready.evidence }), 'accepted', 'rep', 'ok')).toThrow(TaskError);
    expect(() => taskTransition(task({ status: 'submitted' }), 'rejected', 'boss', '')).toThrow(/rejection note/);
    expect(taskTransition(task({ status: 'submitted' }), 'accepted', 'boss', 'Good').status).toBe('accepted');
  });
  it('escalates overdue open tasks', () => {
    expect(tasksToEscalate([task(), task({ id: 'T2', status: 'accepted' })], '2026-12-23T03:00:00Z')).toEqual(['T']);
  });
});

describe('audit', () => {
  it('redacts phone, email and secrets', () => {
    const r = redact({ phone: '0901234567', email: 'an@example.com', nested: { api_key: 'abc', phone_normalized: '0901234567' }, name: 'An' }) as Record<string, unknown>;
    expect(r.phone).toBe('*******567');
    expect(r.email).toBe('a***@example.com');
    expect((r.nested as Record<string, unknown>).api_key).toBe('[REDACTED]');
    expect(r.name).toBe('An');
    const e = auditEvent({ id: '1', tenant_id: 't', at: 'x', actor_uid: 'u', action: 'lead.create', entity: 'lead', entity_id: 'L', after: { phone: '0901234567' }, request_id: 'r' });
    expect(JSON.stringify(e)).not.toContain('0901234567');
  });
});
