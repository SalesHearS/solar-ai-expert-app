/**
 * Pricebook gate. A quote may only be priced from an APPROVED pricebook that is effective on the
 * quote date (Asia/Ho_Chi_Minh calendar date) and has valid, non-negative prices for every SKU used.
 */
import { issue, type EngineIssue } from './issues';

export interface PricebookItem {
  sku: string;
  currency: 'VND';
  unitCost: number;
  unitSell: number;
  vatRate: number;
  laborCost: number;
  shippingCost: number;
}

export interface Pricebook {
  id: string;
  version: string;
  status: 'draft' | 'approved' | 'retired';
  validFrom: string; // YYYY-MM-DD
  validTo: string; // YYYY-MM-DD
  approvedBy: string | null;
  approvalTimestamp: string | null;
  sourceDocument: string;
  demo: boolean;
  items: PricebookItem[];
}

export function checkPricebook(pb: Pricebook | null | undefined, asOfDate: string, skus: readonly string[] = []): EngineIssue[] {
  if (!pb) return [issue('PRICEBOOK_MISSING', 'error', 'No pricebook selected: quote blocked.')];
  const out: EngineIssue[] = [];
  if (pb.status !== 'approved') out.push(issue('PRICEBOOK_NOT_APPROVED', 'error', `Pricebook ${pb.id} v${pb.version} is ${pb.status}, not approved: quote blocked.`));
  if (!pb.approvedBy || !pb.approvalTimestamp) out.push(issue('PRICEBOOK_NO_APPROVER', 'error', 'Pricebook has no approver or approval time: quote blocked.'));
  if (asOfDate < pb.validFrom) out.push(issue('PRICEBOOK_NOT_YET_VALID', 'error', `Pricebook is valid only from ${pb.validFrom}: quote blocked.`));
  if (asOfDate > pb.validTo) out.push(issue('PRICEBOOK_EXPIRED', 'error', `Pricebook expired on ${pb.validTo}: quote blocked.`));
  if (pb.validTo < pb.validFrom) out.push(issue('PRICEBOOK_DATES_INVALID', 'error', 'Pricebook validity end is before its start.'));
  const seen = new Set<string>();
  for (const it of pb.items) {
    if (seen.has(it.sku)) out.push(issue('PRICEBOOK_DUPLICATE_SKU', 'error', `SKU ${it.sku} appears twice in the pricebook.`));
    seen.add(it.sku);
    if (it.currency !== 'VND') out.push(issue('PRICEBOOK_CURRENCY', 'error', `SKU ${it.sku} is not priced in VND.`));
    const nums = [it.unitCost, it.unitSell, it.laborCost, it.shippingCost];
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) out.push(issue('PRICEBOOK_NEGATIVE_PRICE', 'error', `SKU ${it.sku} has a negative or invalid price: quote blocked.`));
    if (!(it.vatRate >= 0 && it.vatRate < 1)) out.push(issue('PRICEBOOK_VAT_INVALID', 'error', `SKU ${it.sku} has an invalid VAT rate.`));
    if (it.unitSell < it.unitCost) out.push(issue('PRICEBOOK_NEGATIVE_MARGIN', 'warning', `SKU ${it.sku} sells below cost; CFO approval required.`));
  }
  for (const sku of skus) if (!seen.has(sku)) out.push(issue('PRICEBOOK_SKU_MISSING', 'error', `SKU ${sku} has no price in pricebook ${pb.id} v${pb.version}: quote blocked.`));
  if (pb.demo) out.push(issue('PRICEBOOK_DEMO', 'warning', 'DEMO pricebook: prices are synthetic and the quote is watermarked DEMO.'));
  return out;
}

export function priceOf(pb: Pricebook, sku: string): PricebookItem | undefined {
  return pb.items.find((i) => i.sku === sku);
}
