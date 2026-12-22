/**
 * Import of the company's own project sizing sheet (exported to JSON). In the DEMO the data stays in the browser
 * that loads it; in the official version it goes to the company's Firestore. The file is never part of the app.
 * Only what the sheet states is imported; every gap is listed as missing, nothing is filled in.
 */
import { z } from 'zod';

const num = z.number().finite().nullable();
export const projectSchema = z.object({
  ref: z.string().min(1).max(40),
  title: z.string().min(2).max(200),
  contact_person: z.string().max(100).nullable(),
  site_name: z.string().max(200).nullable(),
  address: z.string().max(300).nullable(),
  maps_url: z.string().max(300).nullable(),
  gps: z.object({ lat: z.number(), lon: z.number() }).nullable(),
  roofs: z.array(z.object({ label: z.string().max(60), length_m: num, width_m: num, note: z.string().max(200).nullable() })).max(10),
  monthly_kwh_min: num, monthly_kwh_max: num, daily_kwh_min: num, daily_kwh_max: num,
  grid_phase: z.string().max(60).nullable(),
  recommended: z.array(z.string().max(300)).max(10),
  alternatives: z.array(z.string().max(300)).max(10),
  inverter: z.string().max(200).nullable(),
  battery: z.string().max(200).nullable(),
  notes: z.array(z.string().max(400)).max(20),
});
export const importFileSchema = z.object({ format: z.literal('sae-project-import-v1'), source: z.string().max(200), projects: z.array(projectSchema).min(1).max(200) });
export type ImportProject = z.infer<typeof projectSchema>;

const n = (v: number | null, unit: string) => (v === null ? null : `${Math.round(v * 100) / 100} ${unit}`);

/** Gaps the team must fill before a quote, derived only from what is absent. */
export function missingFor(p: ImportProject): string[] {
  const m: string[] = ['Phone or email', 'Customer consent', '12 months of electricity bills and tariff', 'Measured roof tilt and azimuth'];
  if (!p.address && !p.site_name) m.push('Site address');
  if (!p.gps && !p.maps_url) m.push('GPS / map location');
  if (p.roofs.length === 0 || p.roofs.some((r) => r.length_m === null || r.width_m === null)) m.push('Roof dimensions');
  if (p.monthly_kwh_min === null && p.daily_kwh_min === null) m.push('Consumption');
  if (!p.grid_phase) m.push('Grid phase');
  return m;
}

export function sizingNote(p: ImportProject, source: string): string {
  const lines: string[] = [`Imported from ${source} (${p.ref}): ${p.title}`];
  if (p.roofs.length) lines.push(`Roof: ${p.roofs.map((r) => `${r.label} ${r.length_m ?? '?'} × ${r.width_m ?? '?'} m${r.note ? ` (${r.note})` : ''}`).join('; ')}`);
  const mon = [n(p.monthly_kwh_min, 'kWh'), n(p.monthly_kwh_max, 'kWh')];
  if (mon[0] || mon[1]) lines.push(`Monthly consumption: ${mon[0] ?? '?'} to ${mon[1] ?? '?'}`);
  const day = [n(p.daily_kwh_min, 'kWh/day'), n(p.daily_kwh_max, 'kWh/day')];
  if (day[0] || day[1]) lines.push(`Daily consumption: ${day[0] ?? '?'} to ${day[1] ?? '?'}`);
  if (p.grid_phase) lines.push(`Grid: ${p.grid_phase}`);
  if (p.recommended.length) lines.push(`Recommended in the sheet: ${p.recommended.join('; ')}`);
  if (p.alternatives.length) lines.push(`Alternatives in the sheet: ${p.alternatives.join('; ')}`);
  if (p.inverter) lines.push(`Inverter: ${p.inverter}`);
  if (p.battery) lines.push(`Battery: ${p.battery}`);
  for (const x of p.notes) lines.push(`Note: ${x}`);
  lines.push(`Missing before a quote: ${missingFor(p).join(', ')}.`);
  return lines.join('\n');
}

export function leadFields(p: ImportProject) {
  return {
    customer_name: (p.contact_person ? `${p.contact_person} – ${p.site_name ?? p.title}` : (p.site_name ?? p.title)).slice(0, 200),
    contact_person: p.contact_person ?? '',
    address: [p.address, p.gps ? `${p.gps.lat}, ${p.gps.lon}` : null].filter(Boolean).join(' · ').slice(0, 500),
    lead_source: `Sizing sheet ${p.ref}`,
    notes: [p.title, p.maps_url].filter(Boolean).join('\n'),
  };
}
