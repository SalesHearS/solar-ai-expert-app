/**
 * Project risks to clear before a contract (ISO 9001 6.1 / IATF 16949 6.1.2.1 risk analysis), derived from the
 * survey and the latest issued quote version. Each risk names who normally clears it.
 */
import type { QuoteSnapshot } from './quote';
import type { Survey } from './survey';

export type RiskCode = 'no_survey' | 'no_quote' | 'quote_expired' | 'quote_pending' | 'estimated_yield' | 'estimated_load'
  | 'export_unknown' | 'unverified_source' | 'engine_warning' | 'demo_data' | 'no_consent';
export interface ProjectRisk { code: RiskCode; level: 'high' | 'medium'; owner: 'sales' | 'engineer' | 'cfo'; detail: string | null }

export function projectRisks(p: { consentGiven: boolean; survey: Survey | null; latest: QuoteSnapshot | null; todayLocal: string }): ProjectRisk[] {
  const out: ProjectRisk[] = [];
  if (!p.consentGiven) out.push({ code: 'no_consent', level: 'high', owner: 'sales', detail: null });
  if (!p.survey) { out.push({ code: 'no_survey', level: 'high', owner: 'sales', detail: null }); return out; }
  const s = p.survey;
  if (s.roofPlanes.some((r) => s.yields[r.id]?.kind === 'nasa_power')) out.push({ code: 'estimated_yield', level: 'medium', owner: 'engineer', detail: null });
  if (s.bills.some((b) => b.estimate)) out.push({ code: 'estimated_load', level: 'medium', owner: 'sales', detail: null });
  if (s.site.exportLimitKw === undefined || s.site.exportLimitKw === null) out.push({ code: 'export_unknown', level: 'medium', owner: 'engineer', detail: null });
  const q = p.latest;
  if (!q) { out.push({ code: 'no_quote', level: 'medium', owner: 'sales', detail: null }); return out; }
  if (q.valid_until_local_date < p.todayLocal) out.push({ code: 'quote_expired', level: 'high', owner: 'sales', detail: q.valid_until_local_date });
  if (q.approval_status === 'pending_approval') out.push({ code: 'quote_pending', level: 'high', owner: 'cfo', detail: q.report_id });
  if (q.demo) out.push({ code: 'demo_data', level: 'high', owner: 'cfo', detail: null });
  for (const m of q.source_manifest) if (m.state !== 'VERIFIED' && m.state !== 'DEMO') out.push({ code: 'unverified_source', level: m.state === 'BLOCKED_REAL_DATA' ? 'high' : 'medium', owner: /yield|Roof/i.test(m.item) ? 'engineer' : /Pricebook|Tariff/.test(m.item) ? 'cfo' : 'sales', detail: m.item });
  for (const i of q.issues.filter((x) => x.severity === 'warning').slice(0, 5)) out.push({ code: 'engine_warning', level: 'medium', owner: 'engineer', detail: i.message });
  return out;
}
