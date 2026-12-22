import { demoWorld, fixedClock, surveyFor } from './helpers';
import { DEMO_TENANT } from '../../src/data/demoSeed';
import { demoStorage } from '../../src/data/service';
import { customerFolder, planSync, safeName, SimulatedStorage, syncKey } from '../../src/domain/docsync';

const tp = `tenants/${DEMO_TENANT}`;
const consent = (by: string, at: string) => ({ given: true, purpose_text: 'x', method: 'written' as const, recorded_at: at, recorded_by: by });

describe('document sync: naming and plan', () => {
  it('keeps Vietnamese names, strips characters Drive/OneDrive reject, and builds a per-customer tree', async () => {
    expect(safeName('Nguyễn Thị Hoa / Quận 1: "A*B"?')).toBe('Nguyễn Thị Hoa Quận 1 A B');
    expect(safeName('...')).toBe('Untitled');
    expect(customerFolder('Solar AI Expert', 'Trần Văn Bình', '0123456789abcdef')).toEqual(['Solar AI Expert', 'Trần Văn Bình (01234567)']);
    const plan = await planSync('onedrive', 'Root', { id: 'L-123456789', customer_name: 'Lê A' }, [{ kind: 'quote_pdf', entityId: 'L-1-v1', name: 'Q.pdf', contentType: 'application/pdf', bytes: new Uint8Array([1, 2, 3]) }]);
    expect(plan[0]!.path).toEqual(['Root', 'Lê A (L-123456)', 'Quotes']);
    expect(plan[0]!.key).toBe(syncKey('onedrive', { kind: 'quote_pdf', entityId: 'L-1-v1' }, plan[0]!.sha));
  });
  it('simulated storage is idempotent per key and versions changed content', async () => {
    const st = new SimulatedStorage('gdrive');
    const f = await st.ensureFolder(['A', 'B']);
    expect(await st.ensureFolder(['A', 'B'])).toBe(f);
    const a = await st.upload(f, 'n.txt', 'text/plain', new Uint8Array([1]), 'k1');
    expect(await st.upload(f, 'n.txt', 'text/plain', new Uint8Array([1]), 'k1')).toEqual(a);
    await st.upload(f, 'n.txt', 'text/plain', new Uint8Array([2]), 'k2');
    expect([...st.files.values()].map((x) => x.name)).toEqual(['n.txt', 'n (v2).txt']);
  });
});

describe('document sync: lead documents to simulated Google Drive', () => {
  it('files issued quote PDFs, meeting notes and the survey once, records status and the CRM timeline, retries failures', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    const sales = w.as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Phan Văn Tú', phone: '0915 000 444' }, { acknowledgedDuplicates: true, consent: consent('demo-sales-1', w.clock.now()) });
    await sales.saveSurvey(surveyFor(lead.id, 'demo-sales-1', w.clock.now()));
    await sales.issueQuote(lead.id, 30);
    await sales.addActivity(lead.id, 'meeting', 'Met the owner on site; wants backup for the fridge', true);
    const drive = demoStorage.find((s) => s.provider === 'gdrive')!;
    drive.failNext = 1; // first upload fails once, then succeeds on retry
    const r1 = await sales.syncDocuments(lead.id);
    expect(r1).toMatchObject({ provider: 'gdrive', uploaded: 3, alreadySynced: 0, failed: 0, skipped: 0 });
    const kinds = r1.records.map((r) => r.kind).sort();
    expect(kinds).toEqual(['meeting_notes', 'quote_pdf', 'survey']);
    const pdf = r1.records.find((r) => r.kind === 'quote_pdf')!;
    expect(pdf.path).toEqual(['Solar AI Expert (DEMO)', `Phan Văn Tú (${lead.id.slice(0, 8)})`, 'Quotes']);
    expect(pdf.name).toMatch(/^SAE-\d{8}-[0-9A-F]{8}-V1\.pdf$/);
    expect(pdf.size_bytes).toBeGreaterThan(10_000);
    expect(r1.records.some((r) => r.attempts === 2)).toBe(true);
    // second run: nothing re-uploaded
    const r2 = await sales.syncDocuments(lead.id);
    expect(r2).toMatchObject({ uploaded: 0, alreadySynced: 3 });
    // new note → only the changed notes file is uploaded
    await sales.addActivity(lead.id, 'call', 'Called back about financing', true);
    expect(await sales.syncDocuments(lead.id)).toMatchObject({ uploaded: 1, alreadySynced: 2 });
    const timeline = await sales.listActivities(lead.id);
    expect(timeline.filter((a) => a.kind === 'file').length).toBe(4);
    expect(timeline.some((a) => a.summary.includes('Google Drive (simulated)'))).toBe(true);
    expect((await sales.listDocSync(lead.id)).length).toBe(4);
    // another rep cannot sync or read this lead's documents
    await expect(w.as('demo-sales-2', 'sales').syncDocuments(lead.id)).rejects.toThrow(/not accessible/);
  }, 30_000);
  it('without a configured provider, documents are recorded as skipped and nothing is uploaded', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    await w.store.set(`${tp}/settings/document_storage`, { provider: null, simulated: true, root_folder_name: 'X' });
    const sales = w.as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Hồ Văn Phú', phone: '0916 000 555' }, { acknowledgedDuplicates: true, consent: null });
    await sales.addActivity(lead.id, 'note', 'Initial note', true);
    const r = await sales.syncDocuments(lead.id);
    expect(r).toMatchObject({ provider: null, uploaded: 0, skipped: 1 });
    expect(r.records[0]!.last_error).toMatch(/No document storage/);
  });
  it('only an admin can switch the provider; the switch is audited and the next sync goes to OneDrive', async () => {
    const w = await demoWorld(fixedClock('2026-12-21T03:00:00.000Z'));
    await expect(w.as('demo-manager', 'manager').setStorageSettings({ provider: 'onedrive', root_folder_name: 'X1' })).rejects.toThrow(/Only an admin/);
    const admin = w.as('demo-admin', 'admin');
    await expect(admin.setStorageSettings({ provider: 'onedrive', root_folder_name: ' ' })).rejects.toThrow(/2 to 80/);
    await admin.setStorageSettings({ provider: 'onedrive', root_folder_name: 'Hồ sơ khách hàng' });
    expect(await admin.getStorageSettings()).toEqual({ provider: 'onedrive', simulated: true, root_folder_name: 'Hồ sơ khách hàng' });
    const audit = await w.store.list<{ action: string }>(`${tp}/audit_events`);
    expect(audit.some((a) => a.action === 'settings.document_storage')).toBe(true);
    const sales = w.as('demo-sales-1', 'sales');
    const lead = await sales.createLead({ customer_name: 'Vũ Thị Lan', phone: '0917 000 666' }, { acknowledgedDuplicates: true, consent: null });
    await sales.addActivity(lead.id, 'visit', 'Site visit done', true);
    const r = await sales.syncDocuments(lead.id);
    expect(r.provider).toBe('onedrive');
    expect(r.records[0]!.path[0]).toBe('Hồ sơ khách hàng');
  });
});
