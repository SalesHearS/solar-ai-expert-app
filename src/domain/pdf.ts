/**
 * Preliminary quote PDF (customer or internal edition) rendered from an issued, hashed snapshot.
 * Uses an embedded Unicode font (DejaVu Sans) so Vietnamese names and addresses print correctly.
 */
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { QuoteVersion } from './quote';
import type { RoofPlaneInput } from '../engine/roof';
import type { Rect } from '../engine/geometry';
import { renderCustomerPdf, type PdfLocale } from './pdfCustomer';
export type { PdfLocale } from './pdfCustomer';

export interface PdfFonts { regular: Uint8Array; bold: Uint8Array }
export type PdfEdition = 'customer' | 'internal';

export const A4: [number, number] = [595.28, 841.89];
export const M = 40;

const vnd = (v: number) => `${Math.round(v).toLocaleString('en-US')} VND`;
const kwh = (v: number) => `${Math.round(v).toLocaleString('en-US')} kWh`;
const pct = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const yrs = (v: number | null) => (v === null ? 'not within period' : `${v.toFixed(1)} years`);

export class Writer {
  page!: PDFPage;
  y = 0;
  pages = 0;
  constructor(private doc: PDFDocument, readonly font: PDFFont, readonly bold: PDFFont, private footer: string, private watermark: string | null) { this.newPage(); }
  newPage() {
    this.page = this.doc.addPage(A4);
    this.pages++;
    this.y = A4[1] - M;
    if (this.watermark) this.page.drawText(this.watermark, { x: 90, y: 380, size: 54, font: this.bold, color: rgb(0.85, 0.2, 0.2), opacity: 0.18, rotate: degrees(35) });
    this.page.drawText(this.footer, { x: M, y: 20, size: 7, font: this.font, color: rgb(0.4, 0.4, 0.4) });
  }
  ensure(h: number) { if (this.y - h < 40) this.newPage(); }
  wrap(text: string, size: number, font: PDFFont, width: number): string[] {
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) > width && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  text(t: string, opts: { size?: number; bold?: boolean; color?: [number, number, number]; indent?: number } = {}) {
    const size = opts.size ?? 9;
    const font = opts.bold ? this.bold : this.font;
    const x = M + (opts.indent ?? 0);
    for (const line of this.wrap(t, size, font, A4[0] - x - M)) {
      this.ensure(size + 4);
      this.page.drawText(line, { x, y: this.y - size, size, font, color: rgb(...(opts.color ?? [0, 0, 0])) });
      this.y -= size + 3;
    }
  }
  heading(t: string) { this.y -= 6; this.text(t, { size: 12, bold: true, color: [0.06, 0.32, 0.2] }); this.y -= 2; }
  row(cells: string[], widths: number[], bold = false) {
    const size = 8;
    this.ensure(size + 5);
    let x = M;
    cells.forEach((c, i) => {
      const w = widths[i] ?? 60;
      let s = c;
      const f = bold ? this.bold : this.font;
      while (s.length > 1 && f.widthOfTextAtSize(s, size) > w - 4) s = s.slice(0, -2) + '…';
      this.page.drawText(s, { x, y: this.y - size, size, font: f });
      x += w;
    });
    this.y -= size + 4;
  }
  gap(h = 6) { this.y -= h; }
  /** Plan view of a roof plane with obstacles and module placements, scaled into a box. */
  roofLayout(plane: RoofPlaneInput, placements: readonly Rect[], caption?: string) {
    const g = plane.geometry;
    const pts = g.kind === 'rect' ? [{ x: 0, y: 0 }, { x: g.lengthM, y: 0 }, { x: g.lengthM, y: g.widthM }, { x: 0, y: g.widthM }] : g.points;
    const maxX = Math.max(1, ...pts.map((p) => p.x));
    const maxY = Math.max(1, ...pts.map((p) => p.y));
    const boxW = 300;
    const scale = Math.min(boxW / maxX, 150 / maxY);
    const h = maxY * scale;
    this.ensure(h + 18);
    const x0 = M + 6;
    const y0 = this.y - h;
    const P = (x: number, y: number) => ({ x: x0 + x * scale, y: y0 + y * scale });
    for (let i = 0; i < pts.length; i++) {
      const a = P(pts[i]!.x, pts[i]!.y);
      const b = P(pts[(i + 1) % pts.length]!.x, pts[(i + 1) % pts.length]!.y);
      this.page.drawLine({ start: a, end: b, thickness: 0.8, color: rgb(0.36, 0.4, 0.42) });
    }
    const box = (r: Rect, fill: [number, number, number]) => { const o = P(r.x, r.y); this.page.drawRectangle({ x: o.x, y: o.y, width: r.w * scale, height: r.h * scale, color: rgb(...fill), borderColor: rgb(1, 1, 1), borderWidth: 0.3 }); };
    plane.corridors.forEach((c) => box(c, [1, 0.95, 0.8]));
    plane.obstacles.forEach((o) => box(o, [0.97, 0.84, 0.85]));
    placements.forEach((r) => box(r, [0.12, 0.31, 0.47]));
    this.y = y0 - 4;
    this.text(caption ?? `${plane.label}: ${placements.length} modules on ${maxX.toFixed(1)} × ${maxY.toFixed(1)} m (pink = obstacle, cream = walkway). Preliminary layout, not an engineered drawing.`, { size: 7 });
  }
  /** Monthly PV (orange) vs load (grey) bars. */
  monthlyBars(pv: readonly number[], load: readonly number[], labels?: { months: string[]; caption: (peak: number) => string }) {
    const H = 70;
    const W = 360;
    this.ensure(H + 22);
    const max = Math.max(1, ...pv, ...load);
    const bw = W / 12;
    const base = this.y - H;
    const names = labels?.months ?? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let m = 0; m < 12; m++) {
      const x = M + 6 + m * bw;
      this.page.drawRectangle({ x: x + 2, y: base, width: bw / 2 - 2, height: ((load[m] ?? 0) / max) * H, color: rgb(0.68, 0.71, 0.74) });
      this.page.drawRectangle({ x: x + bw / 2, y: base, width: bw / 2 - 2, height: ((pv[m] ?? 0) / max) * H, color: rgb(0.94, 0.65, 0) });
      this.page.drawText(names[m]!, { x: x + 4, y: base - 9, size: 6, font: this.font, color: rgb(0.36, 0.4, 0.42) });
    }
    this.y = base - 12;
    this.text(labels ? labels.caption(max) : `Monthly PV production (orange) vs load (grey); peak ${Math.round(max).toLocaleString('en-US')} kWh.`, { size: 7 });
  }
}

export async function renderQuotePdf(q: QuoteVersion, fonts: PdfFonts, edition: PdfEdition = 'customer', locale: PdfLocale = 'vi'): Promise<Uint8Array> {
  if (edition === 'customer') return renderCustomerPdf(q, fonts, locale);
  const s = q.snapshot;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  doc.setTitle(`Preliminary quotation ${s.report_id}`);
  doc.setSubject(`SHA-256 ${q.content_hash}`);
  doc.setProducer('Solar AI Expert');
  doc.setCreationDate(new Date(s.issued_at));
  doc.setModificationDate(new Date(s.issued_at));
  const w = new Writer(doc, font, bold, `${s.report_id} · v${s.version} · SHA-256 ${q.content_hash} · ${edition === 'internal' ? 'INTERNAL – CONFIDENTIAL' : 'Preliminary – not a contract'}`, s.demo ? 'DEMO – NOT A REAL QUOTE' : null);

  w.text(edition === 'internal' ? 'PRELIMINARY QUOTATION – INTERNAL EDITION' : 'PRELIMINARY SOLAR PV QUOTATION', { size: 16, bold: true, color: [0.06, 0.32, 0.2] });
  if (s.demo) w.text('DEMO: built from synthetic fixtures (equipment, prices, tariff and/or yield). Not valid for any customer.', { bold: true, color: [0.8, 0.1, 0.1] });
  w.gap();
  w.row(['Report ID', s.report_id], [110, 400]);
  w.row(['Version', String(s.version)], [110, 400]);
  w.row(['Issued (Asia/Ho_Chi_Minh)', new Date(s.issued_at).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })], [110, 400]);
  w.row(['Sales owner', s.issued_by_name], [110, 400]);
  w.row(['Valid until', s.valid_until_local_date], [110, 400]);
  w.row(['Approval', s.approval_status.replace(/_/g, ' ')], [110, 400]);
  w.row(['Customer', s.customer.name], [110, 400]);
  w.row(['Site', s.site.address || '—'], [110, 400]);
  if (s.site.lat !== null && s.site.lon !== null) w.row(['GPS', `${s.site.lat.toFixed(6)}, ${s.site.lon.toFixed(6)}`], [110, 400]);
  w.row(['Engine / pricebook / tariff', `${s.engine_version} / ${s.pricebook.id} v${s.pricebook.version} / ${s.tariff.id} v${s.tariff.version}`], [110, 400]);

  w.heading('Roof planes');
  w.row(['Plane', 'Size', 'Tilt', 'Azimuth', 'Shading', 'Measured by', 'Confidence'], [90, 110, 40, 50, 50, 100, 60], true);
  for (const r of s.roofPlanes) {
    const size = r.geometry.kind === 'rect' ? `${r.geometry.lengthM} × ${r.geometry.widthM} m` : `polygon (${r.geometry.points.length} pts)`;
    w.row([r.label, size, `${r.tiltDeg}°`, `${r.azimuthDeg}°`, `${Math.round(r.shadingLoss * 100)}%`, r.measurementSource.replace(/_/g, ' '), `${Math.round(r.confidence * 100)}%`], [90, 110, 40, 50, 50, 100, 60]);
  }

  w.heading('Billing and load');
  w.text(`${s.billing.billsCount} bill(s); annual load ${kwh(s.billing.monthlyKwh.reduce((a, b) => a + b, 0))}; tariff ${s.billing.tariffId} v${s.billing.tariffVersion}; interval data: ${s.billing.hasIntervalData ? 'yes' : 'no – self-consumption is an unverified scenario'}.`);

  for (const o of s.options) {
    w.heading(`Option: ${o.tier.toUpperCase()} – ${o.objective}`);
    for (const e of o.explanation) w.text(`• ${e}`, { indent: 6 });
    const d = o.design;
    if (!d) { w.text('No design available for this option.'); continue; }
    w.text(`${d.moduleCount} × ${d.module.label} (${d.module.stcWp} Wp) = ${d.dcKwp} kWp DC; ${d.inverter.count} × ${d.inverter.label} (${d.inverter.acKw} kW AC); strings per plane: ${(d.stringPlan ?? []).map((p) => `${p.planeId} ${p.strings} × ${p.modulesPerString} on ${p.mppts} MPPT`).join(', ') || `${d.strings.strings} × ${d.strings.modulesPerString}`} (each roof orientation on its own MPPT).${d.bess ? ` Battery: ${d.bess.units} × ${d.bess.label} (${d.bess.usableKwh} kWh).` : ''}`);
    w.text(`Estimated yield ${kwh(d.energy.annualPvKwh)}/yr; on-site use ${kwh(d.energy.annualSelfKwh)} (${pct(d.energy.selfConsumptionRatio)}, ${d.energy.selfUseState}); exported ${kwh(d.energy.annualExportKwh)} (no export revenue counted)${d.energy.annualCurtailedKwh ? `; curtailed by export limit ${kwh(d.energy.annualCurtailedKwh)}` : ''}.`);
    const layout = d.layout ?? [];
    for (const l of layout) {
      const plane = s.roofPlanes.find((r) => r.id === l.planeId);
      if (plane) w.roofLayout(plane, l.placements);
    }
    w.monthlyBars(d.energy.monthlyPvKwh, s.billing.monthlyKwh);
    if (d.bessDispatch) w.text(`Battery hourly simulation (${d.bessDispatch.state}): ${d.bessDispatch.units} unit(s), ${d.bessDispatch.capacityKwh} kWh, reserve ${d.bessDispatch.reservePct}%; charges ${kwh(d.bessDispatch.annualChargeKwh)}, discharges ${kwh(d.bessDispatch.annualDischargeKwh)} per year (losses ${kwh(d.bessDispatch.lossesKwh)}); battery savings year 1 ${vnd(d.bessDispatch.year1SavingsVnd)}.`);
    w.gap(3);
    w.row(['SKU', 'Item', 'Qty', 'Unit price', 'Amount'], [90, 220, 50, 80, 85], true);
    for (const b of d.bom) w.row([b.sku, b.description, `${b.qty} ${b.unit}`, vnd(b.unitSellVnd), vnd(b.amountVnd)], [90, 220, 50, 80, 85]);
    w.row(['', 'Labour + shipping', '', '', vnd(d.capex.laborVnd + d.capex.shippingVnd)], [90, 220, 50, 80, 85]);
    w.row(['', 'VAT', '', '', vnd(d.capex.vatVnd)], [90, 220, 50, 80, 85]);
    w.row(['', 'Contingency', '', '', vnd(d.capex.contingencyVnd)], [90, 220, 50, 80, 85]);
    if (d.capex.discountVnd) w.row(['', 'Approved discount', '', '', `-${vnd(d.capex.discountVnd)}`], [90, 220, 50, 80, 85]);
    w.row(['', 'TOTAL (incl. VAT)', '', '', vnd(d.capex.totalVnd)], [90, 220, 50, 80, 85], true);
    w.text(`Year-1 bill savings ${vnd(d.finance.year1SavingsVnd)}; NPV ${vnd(d.finance.npvVnd)}; IRR ${d.finance.irrPct === null ? `n/a (${d.finance.irrNote ?? ''})` : `${d.finance.irrPct.toFixed(2)}%`}; simple payback ${yrs(d.finance.simplePaybackYears)}; discounted payback ${yrs(d.finance.discountedPaybackYears)}.`);
    {
      let cum = -d.capex.totalVnd;
      const parts = d.finance.cashflowsVnd.map((f, i) => { cum += f; return `Y${i + 1} ${vnd(f)} (cum. ${vnd(cum)})`; });
      w.text('Net cash flow by year: ' + parts.join('; '), { size: 7 });
    }
    if (edition === 'internal') {
      w.text(`Internal cost ${vnd(d.internal.costVnd)}; margin ${vnd(d.internal.marginVnd)} (${((d.internal.marginVnd / Math.max(1, d.capex.totalVnd - d.capex.vatVnd)) * 100).toFixed(1)}% of net price).`, { bold: true });
      w.text('Sensitivity (NPV): ' + d.sensitivity.map((r) => `${r.variable} ${r.changePct > 0 ? '+' : ''}${r.changePct}%: ${vnd(r.npvVnd)}`).join('; '), { size: 7 });
    }
  }

  w.heading('Assumptions');
  for (const a of s.assumptions) w.text(`• ${a}`, { indent: 6 });
  if (s.missing_data.length) {
    w.heading('Missing data / limitations');
    for (const m of s.missing_data) w.text(`• ${m}`, { indent: 6 });
  }
  w.heading('Technical and legal risks');
  for (const r of ['String voltages, protection, earthing, lightning protection, roof loading and fire safety require a qualified engineer\'s design and sign-off.', 'Grid connection and any export arrangement require approval under the regulations in force at the time; no export revenue is included.', 'Roof dimensions marked as not physically measured must be verified on site.']) w.text(`• ${r}`, { indent: 6 });
  w.heading('Source manifest');
  for (const m of s.source_manifest) w.text(`• ${m.item}: ${m.source}${m.version ? ` v${m.version}` : ''} [${m.state}]`, { indent: 6, size: 8 });
  w.heading('Integrity');
  w.text(`Snapshot SHA-256 (${q.canonicalization}): ${q.content_hash}`, { size: 8 });
  w.heading('Disclaimer');
  w.text(s.disclaimer, { size: 8 });
  return doc.save({ useObjectStreams: false });
}
