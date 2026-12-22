import { demoWorld, fixedClock } from './helpers';
import { missingFor } from '../../src/domain/projectImport';

// Synthetic example only; real project files are never committed.
const file = {
  format: 'sae-project-import-v1', source: 'example.xlsx',
  projects: [
    { ref: 'P-A', title: 'Project A - 10 kW', contact_person: 'Anh Ví Dụ', site_name: 'Số 1 Đường Mẫu', address: 'Số 1 Đường Mẫu, TP.HCM', maps_url: null, gps: null,
      roofs: [{ label: 'Mái', length_m: 5, width_m: 10, note: null }], monthly_kwh_min: 500, monthly_kwh_max: 900, daily_kwh_min: null, daily_kwh_max: null, grid_phase: null,
      recommended: ['16 panels 710–730 W'], alternatives: [], inverter: 'Example 10 kW', battery: null, notes: [] },
    { ref: 'P-B', title: 'Project B', contact_person: null, site_name: null, address: null, maps_url: null, gps: { lat: 9.2, lon: 105.4 },
      roofs: [{ label: 'Mái', length_m: null, width_m: null, note: null }], monthly_kwh_min: null, monthly_kwh_max: null, daily_kwh_min: 25, daily_kwh_max: 50, grid_phase: '1-phase',
      recommended: [], alternatives: [], inverter: null, battery: null, notes: [] },
  ],
};

describe('project import (DEMO, this device only)', () => {
  it('creates one customer per project with a sizing note and the missing list; re-import skips; others cannot import', async () => {
    const w = await demoWorld(fixedClock('2026-12-22T03:00:00.000Z'));
    const s = w.as('demo-sales-1', 'sales');
    const r = await s.importProjects(file);
    expect(r).toMatchObject({ created: 2, skipped: 0 });
    const leads = await s.listLeads();
    const a = leads.find((l) => l.lead_source === 'Sizing sheet P-A')!;
    expect(a).toMatchObject({ customer_name: 'Anh Ví Dụ – Số 1 Đường Mẫu', phone: '', consent: null, status: 'new' });
    const note = (await s.listActivities(a.id)).find((x) => x.kind === 'note')!.summary;
    expect(note).toContain('Monthly consumption: 500 kWh to 900 kWh');
    expect(note).toContain('Missing before a quote: Phone or email, Customer consent');
    const b = leads.find((l) => l.lead_source === 'Sizing sheet P-B')!;
    expect(b.customer_name).toBe('Project B');
    expect(missingFor(file.projects[1] as never)).toEqual(expect.arrayContaining(['Site address', 'Roof dimensions']));
    expect(await s.importProjects(file)).toMatchObject({ created: 0, skipped: 2 });
    expect((await s.myNextActions()).filter((x) => x.kind === 'no_next_step')).toHaveLength(2);
    await expect(s.importProjects({ format: 'other' })).rejects.toThrow(/not a Solar AI Expert project import/);
    await expect(w.as('demo-cfo', 'cfo').importProjects(file)).rejects.toThrow(/cannot import/);
  });
});
