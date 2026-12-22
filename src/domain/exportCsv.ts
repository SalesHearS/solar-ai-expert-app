/** CSV export of the pipeline for reports and backup. Excel-friendly: UTF-8 with BOM, CRLF, quoted cells. */
import type { Followup, Lead, Member } from './types';
import type { QuoteHeader } from './server';

/** Neutralise spreadsheet formulas (CSV injection) and quote every cell. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function pipelineCsv(p: { leads: Lead[]; quotes: Map<string, QuoteHeader>; followupsByLead: Map<string, Followup[]>; members: Member[]; header: string[]; statusLabel: (s: string) => string }): string {
  const name = (uid: string) => p.members.find((m) => m.uid === uid)?.display_name ?? uid;
  const rows = [...p.leads].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((l) => {
    const q = p.quotes.get(l.id);
    const next = (p.followupsByLead.get(l.id) ?? []).filter((f) => f.status === 'scheduled').map((f) => f.due_local_date).sort()[0] ?? '';
    return [l.customer_name, l.phone, l.email, l.address, l.contact_person, l.lead_source, p.statusLabel(l.status), name(l.owner_uid), q?.latest_report_id ?? '', q?.latest_value_vnd ?? '', q ? (q.demo ? 'DEMO' : '') : '', next, l.created_at.slice(0, 10)];
  });
  return toCsv(p.header, rows);
}
