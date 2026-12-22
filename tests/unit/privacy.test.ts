import { describe, expect, it } from 'vitest';
import { demoWorld, surveyFor } from './helpers';
import { ERASED_NAME } from '../../src/data/service';

async function setup() {
  const w = await demoWorld();
  const sales = w.as('demo-sales-1', 'sales');
  const lead = await sales.createLead({ customer_name: 'Nguyễn Thị Hoa', phone: '0901 234 567', address: '12 Lê Lợi, Quận 1' }, { acknowledgedDuplicates: false, consent: { given: true, purpose_text: 'x', method: 'written', recorded_at: w.clock.now(), recorded_by: 'demo-sales-1' } });
  await sales.saveSurvey(surveyFor(lead.id, 'demo-sales-1', w.clock.now()));
  return { ...w, sales, lead };
}

describe('personal data: access, erasure, retention', () => {
  it('a manager exports everything held about one customer; sales cannot', async () => {
    const { as, sales, lead } = await setup();
    await expect(sales.exportCustomerData(lead.id)).rejects.toThrow(/manager or an admin/);
    const x = await as('demo-manager', 'manager').exportCustomerData(lead.id);
    expect(x.format).toBe('sae-customer-data-v1');
    expect(x.lead.phone).toBe('0901 234 567');
    expect(x.surveys).toHaveLength(1);
    expect(x.activities.length).toBeGreaterThan(0);
  });
  it('an admin erases personal data; the lead can no longer be quoted', async () => {
    const { as, sales, lead } = await setup();
    await expect(as('demo-manager', 'manager').eraseCustomerData(lead.id, 'customer asked')).rejects.toThrow(/Only an admin/);
    const admin = as('demo-admin', 'admin');
    await expect(admin.eraseCustomerData(lead.id, 'no')).rejects.toThrow(/reason/);
    await admin.eraseCustomerData(lead.id, 'Customer asked by phone 22/12/2026');
    const l = (await admin.getLead(lead.id))!;
    expect(l).toMatchObject({ customer_name: ERASED_NAME, phone: '', email: '', address: '', notes: '' });
    expect(l.erased!.reason).toMatch(/Customer asked/);
    expect(l.consent!.withdrawn_at).toBeTruthy();
    const sv = (await admin.getSurvey(lead.id))!;
    expect(sv.site).toMatchObject({ address: '', lat: null, lon: null, mapsUrl: '' });
    await expect(sales.issueQuote(lead.id, 30)).rejects.toThrow(/consent/);
    await expect(admin.eraseCustomerData(lead.id, 'again please')).rejects.toThrow(/already erased/);
    expect((await admin.listAudit()).some((e) => e.action === 'privacy.erase')).toBe(true);
  });
  it('lists closed leads past the retention period', async () => {
    const { as, sales, lead, clock } = await setup();
    const admin = as('demo-admin', 'admin');
    await expect(admin.setRetentionMonths(3)).rejects.toThrow(/6 to 120/);
    await admin.setRetentionMonths(12);
    await sales.changeStatus(lead.id, 'lost', 'went with a competitor');
    expect(await admin.leadsPastRetention()).toHaveLength(0);
    clock.advance(400 * 24 * 3600 * 1000);
    expect((await admin.leadsPastRetention()).map((l) => l.id)).toEqual([lead.id]);
  });
});

describe('admin backup', () => {
  it('exports every collection for an admin only, and records it', async () => {
    const { as, lead } = await setup();
    await expect(as('demo-manager', 'manager').exportAll()).rejects.toThrow(/Only an admin/);
    const b = await as('demo-admin', 'admin').exportAll();
    expect(b.format).toBe('sae-backup-v1');
    expect((b.collections.leads as Array<{ id: string }>).some((l) => l.id === lead.id)).toBe(true);
    expect(b.collections['leads/*/surveys']!.length).toBe(1);
    expect((await as('demo-admin', 'admin').listAudit()).some((e) => e.action === 'backup.export')).toBe(true);
  });
});
