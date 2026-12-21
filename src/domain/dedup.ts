/** Phone/email/address normalisation and duplicate detection. Duplicates are warned about, never auto-merged. */
export function normalizePhoneVN(raw: string): string {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+84')) d = '0' + d.slice(3);
  else if (d.startsWith('0084')) d = '0' + d.slice(4);
  else if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2);
  d = d.replace(/\+/g, '');
  return d;
}

export function isPlausibleVnPhone(normalized: string): boolean {
  return /^0\d{9,10}$/.test(normalized);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const ABBREV: Array<[RegExp, string]> = [
  [/\bp\.?\s/g, 'phuong '], [/\bq\.?\s/g, 'quan '], [/\btp\.?\s/g, 'thanh pho '], [/\bkp\.?\s/g, 'khu pho '],
  [/\bst\.?\b/g, 'street'], [/\bdist\.?\b/g, 'district'], [/\bward\b/g, 'phuong'], [/\bdistrict\b/g, 'quan'],
];

export function normalizeAddress(raw: string): string {
  let s = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  s = s.replace(/[.,;#/\\-]+/g, ' ') + ' ';
  for (const [re, rep] of ABBREV) s = s.replace(re, rep);
  return s.replace(/\s+/g, ' ').trim();
}

export interface DedupCandidate { id: string; phone_normalized: string; email_normalized: string; address_normalized: string; customer_name: string }

function tokens(s: string): Set<string> {
  return new Set(s.split(' ').filter((t) => t.length > 1));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

export function findDuplicates(lead: Omit<DedupCandidate, 'id'>, existing: readonly DedupCandidate[]): Array<{ lead_id: string; score: number; reasons: string[] }> {
  const out: Array<{ lead_id: string; score: number; reasons: string[] }> = [];
  const addrTokens = tokens(lead.address_normalized);
  const nameTokens = tokens(normalizeAddress(lead.customer_name));
  for (const e of existing) {
    const reasons: string[] = [];
    let score = 0;
    if (lead.phone_normalized && lead.phone_normalized === e.phone_normalized) { score += 0.6; reasons.push('Same phone number'); }
    if (lead.email_normalized && lead.email_normalized === e.email_normalized) { score += 0.5; reasons.push('Same email'); }
    const a = jaccard(addrTokens, tokens(e.address_normalized));
    if (a >= 0.7) { score += 0.3 * a; reasons.push(`Similar address (${Math.round(a * 100)}%)`); }
    const n = jaccard(nameTokens, tokens(normalizeAddress(e.customer_name)));
    if (n >= 0.6 && reasons.length > 0) { score += 0.1; reasons.push('Similar name'); }
    if (reasons.length > 0 && score >= 0.3) out.push({ lead_id: e.id, score: Math.min(1, Math.round(score * 100) / 100), reasons });
  }
  return out.sort((x, y) => y.score - x.score);
}
