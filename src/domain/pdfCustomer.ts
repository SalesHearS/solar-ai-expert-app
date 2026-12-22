/**
 * Customer edition of the preliminary quote, designed to help the customer decide:
 * page 1 is a one-page decision summary (three options side by side, one recommended, one bundled price each,
 * next steps); detail pages show scope without unit prices or internal codes, the roof layout, monthly yield
 * and savings; assumptions, limits and the document's integrity data come last.
 * Internal economics (cost, margin, pricebook formula, unit prices) never appear here; they stay in the
 * internal edition. Vietnamese is the default locale for customers; English is available.
 */
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { A4, M, Writer, type PdfFonts } from './pdf';
import { DISCLAIMER, type OptionSnapshot, type QuoteVersion } from './quote';

export type PdfLocale = 'vi' | 'en';

interface Strings {
  title: string; demoBanner: string; demoNote: string; footerNote: string;
  preparedFor: string; site: string; date: string; validUntil: string; advisor: string; ref: string;
  intro: (bills: number, annualKwh: string) => string; introNoBills: string;
  tier: Record<OptionSnapshot['tier'], string>; tierWhy: Record<OptionSnapshot['tier'], string>;
  recommended: string; system: string; battery: string; noBattery: string; yield: string; savings: string; payback: string;
  price: string; priceNote: string; discount: string; notAvailable: string; notWithin: string; years: string;
  whyTitle: string; whyBalanced: (ss: string) => string; nextTitle: string; next: (until: string) => string[];
  detailTitle: (tier: string) => string; scope: string; scopeBundle: string; qty: string; item: string;
  priceTitle: string; beforeVat: string; vat: string; total: string; included: string;
  layoutCaption: (label: string, n: number, l: string, w: string) => string; months: string[]; monthsCaption: (peak: string) => string;
  energyLine: (y: string, self: string, ratio: string, exp: string) => string; unverified: string;
  co2Line: (perYear: string, total: string, years: number, factor: string, year: number) => string;
  cumTitle: string; cumYear: (y: number) => string; npv: (years: number) => string;
  roofTitle: string; roofCols: string[]; measured: Record<string, string>;
  assumptionsTitle: string; assumptionsNote: string; missingTitle: string; risksTitle: string; risks: string[];
  docTitle: string; docLine: (engine: string, pb: string, tariff: string) => string; hash: string; disclaimer: string;
}

const VI: Strings = {
  title: 'BÁO GIÁ SƠ BỘ HỆ THỐNG ĐIỆN MẶT TRỜI',
  demoBanner: 'BẢN DEMO – KHÔNG PHẢI BÁO GIÁ THẬT',
  demoNote: 'DEMO: dựng từ dữ liệu mẫu (thiết bị, giá, biểu giá điện và/hoặc sản lượng). Không dùng cho khách hàng.',
  footerNote: 'Báo giá sơ bộ – không phải hợp đồng',
  preparedFor: 'Kính gửi', site: 'Địa điểm', date: 'Ngày lập', validUntil: 'Giữ giá đến', advisor: 'Tư vấn viên', ref: 'Số báo giá',
  intro: (bills, kwh) => `Dựa trên ${bills} hóa đơn điện (khoảng ${kwh}/năm) và khảo sát mái, chúng tôi chuẩn bị ba phương án để anh/chị so sánh. Mỗi phương án là một giá trọn gói đã gồm thiết bị, lắp đặt và VAT.`,
  introNoBills: 'Dựa trên khảo sát mái, chúng tôi chuẩn bị ba phương án để anh/chị so sánh. Mỗi phương án là một giá trọn gói đã gồm thiết bị, lắp đặt và VAT.',
  tier: { economy: 'Tiết kiệm', balanced: 'Cân bằng', premium: 'Tối đa' },
  tierWhy: {
    economy: 'Vốn đầu tư thấp, hoàn vốn nhanh nhất trong ngân sách.',
    balanced: 'Tự dùng điện mặt trời nhiều nhất trong các phương án có hiệu quả đầu tư gần tốt nhất.',
    premium: 'Hệ lớn nhất vừa mái; có pin khi cần dự phòng hoặc khi số liệu đo cho thấy pin có lời.',
  },
  recommended: 'KHUYÊN DÙNG', system: 'Công suất', battery: 'Có pin lưu trữ', noBattery: 'Không pin', yield: 'Sản lượng/năm', savings: 'Tiết kiệm năm đầu', payback: 'Hoàn vốn',
  price: 'Giá trọn gói (gồm VAT)', priceNote: 'Đã gồm thiết bị, khung, tủ điện, cáp, lắp đặt, VAT', discount: 'Ưu đãi đã trừ', notAvailable: 'chưa đủ dữ liệu', notWithin: 'ngoài thời gian tính', years: 'năm',
  whyTitle: 'Vì sao chúng tôi khuyên dùng phương án Cân bằng',
  whyBalanced: (ss) => `Phương án này dùng được nhiều điện mặt trời nhất ngay tại nhà (${ss} nhu cầu điện) trong khi hiệu quả đầu tư vẫn gần mức tốt nhất. Nếu ưu tiên vốn thấp, phương án Tiết kiệm là lựa chọn hợp lý.`,
  nextTitle: 'Bước tiếp theo',
  next: (until) => ['Hẹn lịch khảo sát hiện trường để đo xác nhận mái, kết cấu và lưới điện.', `Chọn phương án; giá được giữ đến ${until}.`, 'Ký hợp đồng: thiết bị, model và bảo hành được chốt trong phụ lục hợp đồng.'],
  detailTitle: (tier) => `Phương án ${tier}: chi tiết`, scope: 'Phạm vi cung cấp', scopeBundle: 'Khung giá đỡ, tủ điện bảo vệ AC/DC, cáp, tiếp địa, lắp đặt, đấu nối và bàn giao', qty: 'Số lượng', item: 'Hạng mục',
  priceTitle: 'Giá trọn gói', beforeVat: 'Giá trọn gói chưa VAT', vat: 'VAT', total: 'Tổng cộng (gồm VAT)', included: 'trọn gói',
  layoutCaption: (label, n, l, w) => `${label}: ${n} tấm trên vùng ${l} × ${w} m (hồng: vật cản, vàng nhạt: lối đi). Bố trí sơ bộ, chưa phải bản vẽ thi công.`,
  months: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'],
  monthsCaption: (peak) => `Sản lượng điện mặt trời theo tháng (cam) so với điện tiêu thụ (xám); cao nhất ${peak}.`,
  energyLine: (y, self, ratio, exp) => `Sản lượng ước tính ${y}/năm; dùng tại chỗ ${self} (${ratio}); phát lên lưới ${exp} (không tính tiền bán điện).`,
  co2Line: (py, tot, yrs, fac, yr) => `Giảm phát thải ước tính: khoảng ${py} tấn CO2/năm, ${tot} tấn trong ${yrs} năm (điện dùng tại chỗ × hệ số phát thải lưới điện Việt Nam năm ${yr}: ${fac} tCO2/MWh, Bộ Nông nghiệp và Môi trường công bố). Là số ước tính, không phải tín chỉ carbon.`,
  unverified: 'Tỉ lệ tự dùng là kịch bản ước tính vì chưa có số liệu đo theo giờ.',
  cumTitle: 'Tiền điện tiết kiệm cộng dồn (đã trừ vốn đầu tư)', cumYear: (y) => `Năm ${y}`, npv: (n) => `Giá trị hiện tại ròng sau ${n} năm (NPV)`,
  roofTitle: 'Thông tin mái đã khảo sát', roofCols: ['Mái', 'Kích thước', 'Nghiêng', 'Hướng', 'Che bóng', 'Cách đo'],
  measured: { tape_measured: 'thước dây', laser_measured: 'máy đo laser', drawing: 'bản vẽ', map_scaled: 'đo trên bản đồ', vision_unscaled: 'ước từ ảnh', customer_stated: 'khách cung cấp', demo_fixture: 'dữ liệu mẫu' },
  assumptionsTitle: 'Giả định và lưu ý', assumptionsNote: 'Các giả định kỹ thuật (bản gốc tiếng Anh):', missingTitle: 'Dữ liệu còn thiếu', risksTitle: 'Lưu ý kỹ thuật và pháp lý',
  risks: ['Điện áp chuỗi, bảo vệ, tiếp địa, chống sét, tải trọng mái và phòng cháy cần kỹ sư có chuyên môn thiết kế và ký duyệt.', 'Đấu nối lưới và mọi hình thức phát điện lên lưới phải được phê duyệt theo quy định hiện hành; báo giá không tính tiền bán điện.', 'Kích thước mái chưa đo trực tiếp phải được xác nhận tại hiện trường.'],
  docTitle: 'Thông tin tài liệu', docLine: (e, p, t) => `Phiên bản tính toán ${e} · bảng giá ${p} · biểu giá điện ${t}`, hash: 'Mã toàn vẹn SHA-256',
  disclaimer: 'Đây là thiết kế và báo giá sơ bộ mang tính tư vấn, dựa trên thông tin có tại ngày lập. Báo giá không thay thế khảo sát hiện trường, đánh giá kết cấu, thiết kế điện chi tiết, thẩm định phòng cháy hay phê duyệt đấu nối lưới. Giá và sản lượng dự kiến có thể thay đổi sau khi xác minh thiết bị, hiện trạng công trình và điều khoản thương mại.',
};

const EN: Strings = {
  title: 'PRELIMINARY SOLAR PV QUOTATION',
  demoBanner: 'DEMO – NOT A REAL QUOTE',
  demoNote: 'DEMO: built from synthetic fixtures (equipment, prices, tariff and/or yield). Not valid for any customer.',
  footerNote: 'Preliminary – not a contract',
  preparedFor: 'Prepared for', site: 'Site', date: 'Date', validUntil: 'Price held until', advisor: 'Your advisor', ref: 'Quotation no.',
  intro: (bills, kwh) => `Based on ${bills} electricity bill(s) (about ${kwh} a year) and the roof survey, here are three options to compare. Each is one all-in price covering equipment, installation and VAT.`,
  introNoBills: 'Based on the roof survey, here are three options to compare. Each is one all-in price covering equipment, installation and VAT.',
  tier: { economy: 'Economy', balanced: 'Balanced', premium: 'Maximum' },
  tierWhy: {
    economy: 'Lowest investment, fastest payback within budget.',
    balanced: 'Most solar used on site among the designs with close-to-best return.',
    premium: 'Largest system the roof fits; a battery when backup is needed or measured data shows it pays.',
  },
  recommended: 'RECOMMENDED', system: 'System size', battery: 'With battery', noBattery: 'No battery', yield: 'Yield per year', savings: 'Year-1 savings', payback: 'Payback',
  price: 'All-in price (incl. VAT)', priceNote: 'Equipment, mounting, protection, cabling, installation, VAT', discount: 'Discount applied', notAvailable: 'not enough data', notWithin: 'beyond the period', years: 'years',
  whyTitle: 'Why we recommend the Balanced option',
  whyBalanced: (ss) => `It uses the most solar power on site (${ss} of your demand) while its return stays close to the best. If a lower investment matters most, the Economy option is a sound choice.`,
  nextTitle: 'Next steps',
  next: (until) => ['Book a site visit to confirm the roof, structure and grid connection.', `Choose an option; the price is held until ${until}.`, 'Sign the contract: equipment, models and warranties are fixed in its appendix.'],
  detailTitle: (tier) => `${tier} option: details`, scope: 'Scope of supply', scopeBundle: 'Mounting, AC/DC protection boards, cabling, earthing, installation, connection and handover', qty: 'Qty', item: 'Item',
  priceTitle: 'All-in price', beforeVat: 'All-in price before VAT', vat: 'VAT', total: 'Total (incl. VAT)', included: 'included',
  layoutCaption: (label, n, l, w) => `${label}: ${n} modules on ${l} × ${w} m (pink = obstacle, cream = walkway). Preliminary layout, not a construction drawing.`,
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  monthsCaption: (peak) => `Monthly solar production (orange) vs consumption (grey); peak ${peak}.`,
  energyLine: (y, self, ratio, exp) => `Estimated yield ${y}/yr; used on site ${self} (${ratio}); exported ${exp} (no export revenue counted).`,
  co2Line: (py, tot, yrs, fac, yr) => `Estimated emissions avoided: about ${py} t CO2 per year, ${tot} t over ${yrs} years (on-site use × Vietnam grid emission factor ${yr}: ${fac} tCO2/MWh, published by the Ministry of Agriculture and Environment). An estimate, not a carbon credit.`,
  unverified: 'Self-use is an estimate because no hourly measurements were provided.',
  cumTitle: 'Cumulative bill savings after the investment', cumYear: (y) => `Year ${y}`, npv: (n) => `Net present value over ${n} years`,
  roofTitle: 'Surveyed roof', roofCols: ['Roof', 'Size', 'Tilt', 'Azimuth', 'Shading', 'Measured by'],
  measured: { tape_measured: 'tape', laser_measured: 'laser', drawing: 'drawing', map_scaled: 'map scaled', vision_unscaled: 'photo estimate', customer_stated: 'customer stated', demo_fixture: 'demo data' },
  assumptionsTitle: 'Assumptions and notes', assumptionsNote: 'Technical assumptions:', missingTitle: 'Missing data', risksTitle: 'Technical and legal notes',
  risks: ['String voltages, protection, earthing, lightning protection, roof loading and fire safety require a qualified engineer\'s design and sign-off.', 'Grid connection and any export arrangement require approval under the regulations in force; no export revenue is included.', 'Roof dimensions not physically measured must be verified on site.'],
  docTitle: 'Document details', docLine: (e, p, t) => `Engine ${e} · pricebook ${p} · tariff ${t}`, hash: 'Integrity SHA-256', disclaimer: DISCLAIMER,
};

export const PDF_STRINGS: Record<PdfLocale, Strings> = { vi: VI, en: EN };

const group = (n: number, sep: string) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, sep);

function fmt(locale: PdfLocale) {
  const sep = locale === 'vi' ? '.' : ',';
  const dec = (v: number, d: number) => (locale === 'vi' ? v.toFixed(d).replace('.', ',') : v.toFixed(d));
  return {
    vnd: (v: number) => (locale === 'vi' ? `${group(v, sep)} đ` : `${group(v, sep)} VND`),
    kwh: (v: number) => `${group(v, sep)} kWh`,
    kwp: (v: number) => `${dec(v, 2)} kWp`,
    pct: (v: number | null) => (v === null ? '—' : `${dec(v * 100, 0)}%`),
    dec,
    date: (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return locale === 'vi' ? `${d}/${m}/${y}` : `${d}/${m}/${y}`; },
  };
}

const GREEN: [number, number, number] = [0.06, 0.32, 0.2];
const ORANGE: [number, number, number] = [0.85, 0.45, 0.05];

export async function renderCustomerPdf(q: QuoteVersion, fonts: PdfFonts, locale: PdfLocale = 'vi'): Promise<Uint8Array> {
  const s = q.snapshot;
  const L = PDF_STRINGS[locale];
  const f = fmt(locale);
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  doc.setTitle(`${L.title} ${s.report_id}`);
  doc.setSubject(`SHA-256 ${q.content_hash}`);
  doc.setProducer('Solar AI Expert');
  doc.setLanguage(locale === 'vi' ? 'vi-VN' : 'en');
  doc.setCreationDate(new Date(s.issued_at));
  doc.setModificationDate(new Date(s.issued_at));
  const w = new Writer(doc, font, bold, `${s.report_id} · v${s.version} · ${L.footerNote} · SHA-256 ${q.content_hash.slice(0, 16)}…`, s.demo ? L.demoBanner : null);
  const issuedLocal = new Date(s.issued_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

  // ---------- page 1: decision summary ----------
  w.page.drawRectangle({ x: 0, y: A4[1] - 70, width: A4[0], height: 70, color: rgb(...GREEN) });
  w.page.drawText(L.title, { x: M, y: A4[1] - 38, size: 15, font: bold, color: rgb(1, 1, 1) });
  w.page.drawText(`${L.ref} ${s.report_id} · v${s.version}`, { x: M, y: A4[1] - 56, size: 8.5, font, color: rgb(0.85, 0.95, 0.88) });
  w.y = A4[1] - 84;
  if (s.demo) w.text(L.demoNote, { bold: true, color: [0.8, 0.1, 0.1], size: 8 });
  const kv: Array<[string, string]> = [[L.preparedFor, s.customer.name], [L.site, s.site.address || '—'], [L.date, f.date(issuedLocal)], [L.validUntil, f.date(s.valid_until_local_date)], [L.advisor, s.issued_by_name]];
  for (const [k, v] of kv) w.row([k, v], [110, 405]);
  w.gap(4);
  const annual = s.billing.monthlyKwh.reduce((a, b) => a + b, 0);
  w.text(s.billing.billsCount > 0 ? L.intro(s.billing.billsCount, f.kwh(annual)) : L.introNoBills);
  w.gap(8);

  // three option cards
  const order: OptionSnapshot['tier'][] = ['economy', 'balanced', 'premium'];
  const cards = order.map((t) => s.options.find((o) => o.tier === t)).filter((o): o is OptionSnapshot => !!o);
  const gapX = 8;
  const cw = (A4[0] - 2 * M - gapX * (cards.length - 1)) / Math.max(1, cards.length);
  const ch = 236;
  const top = w.y;
  cards.forEach((o, i) => {
    const x = M + i * (cw + gapX);
    const rec = o.tier === 'balanced' && !!o.design;
    w.page.drawRectangle({ x, y: top - ch, width: cw, height: ch, color: rgb(rec ? 0.93 : 0.97, rec ? 0.98 : 0.97, rec ? 0.94 : 0.97), borderColor: rgb(...(rec ? GREEN : [0.75, 0.78, 0.8] as [number, number, number])), borderWidth: rec ? 1.6 : 0.6 });
    let y = top - 14;
    const line = (t: string, size = 8, b = false, color: [number, number, number] = [0.15, 0.15, 0.15]) => {
      for (const ln of w.wrap(t, size, b ? bold : font, cw - 14)) { w.page.drawText(ln, { x: x + 7, y: y - size, size, font: b ? bold : font, color: rgb(...color) }); y -= size + 3; }
    };
    if (rec) { w.page.drawRectangle({ x: x + 7, y: y - 11, width: bold.widthOfTextAtSize(L.recommended, 7) + 8, height: 12, color: rgb(...GREEN) }); w.page.drawText(L.recommended, { x: x + 11, y: y - 8.5, size: 7, font: bold, color: rgb(1, 1, 1) }); y -= 16; }
    line(L.tier[o.tier], 12, true, GREEN);
    line(L.tierWhy[o.tier], 7, false, [0.35, 0.38, 0.4]);
    y -= 3;
    const d = o.design;
    if (!d) { line(L.notAvailable, 8); return; }
    const stat = (k: string, v: string) => { line(k, 7, false, [0.4, 0.43, 0.45]); line(v, 9.5, true); y -= 1; };
    stat(L.system, `${f.kwp(d.dcKwp)} · ${d.bess ? L.battery : L.noBattery}`);
    stat(L.yield, f.kwh(d.energy.annualPvKwh));
    stat(L.savings, d.finance.year1SavingsVnd > 0 ? f.vnd(d.finance.year1SavingsVnd) : L.notAvailable);
    stat(L.payback, d.finance.simplePaybackYears === null ? L.notWithin : `${f.dec(d.finance.simplePaybackYears, 1)} ${L.years}`);
    y -= 2;
    w.page.drawLine({ start: { x: x + 7, y }, end: { x: x + cw - 7, y }, thickness: 0.5, color: rgb(0.8, 0.82, 0.84) });
    y -= 4;
    line(L.price, 7, false, [0.4, 0.43, 0.45]);
    line(f.vnd(d.capex.totalVnd), 12.5, true, rec ? GREEN : [0.1, 0.1, 0.1]);
    if (d.capex.discountVnd > 0) line(`${L.discount}: ${f.vnd(d.capex.discountVnd)}`, 7, false, ORANGE);
    line(L.priceNote, 6.5, false, [0.45, 0.47, 0.5]);
  });
  w.y = top - ch - 12;

  const bal = s.options.find((o) => o.tier === 'balanced')?.design;
  if (bal) {
    w.text(L.whyTitle, { bold: true, size: 10, color: GREEN });
    w.text(L.whyBalanced(f.pct(bal.energy.selfSufficiencyRatio)), { size: 8.5 });
    w.gap(4);
  }
  w.text(L.nextTitle, { bold: true, size: 10, color: GREEN });
  L.next(f.date(s.valid_until_local_date)).forEach((n, i) => w.text(`${i + 1}. ${n}`, { size: 8.5, indent: 4 }));

  // ---------- detail pages: recommended first, then the others ----------
  const detailOrder = [...cards].sort((a, b) => (a.tier === 'balanced' ? -1 : b.tier === 'balanced' ? 1 : 0));
  for (const o of detailOrder) {
    const d = o.design;
    if (!d) continue;
    w.newPage();
    w.heading(L.detailTitle(L.tier[o.tier]));
    w.text(L.tierWhy[o.tier], { size: 8.5, color: [0.35, 0.38, 0.4] });
    w.gap(2);
    w.text(L.scope, { bold: true, size: 9.5 });
    w.row([L.item, L.qty], [420, 95], true);
    w.row([`${d.module.label} (${d.module.stcWp} Wp) · ${f.kwp(d.dcKwp)}`, `${d.moduleCount}`], [420, 95]);
    w.row([`${d.inverter.label} (${f.dec(d.inverter.acKw, 1)} kW)`, `${d.inverter.count}`], [420, 95]);
    if (d.bess) w.row([`${d.bess.label} (${f.dec(d.bess.usableKwh, 1)} kWh)`, `${d.bess.units}`], [420, 95]);
    w.row([L.scopeBundle, L.included], [420, 95]);
    w.gap(4);
    w.text(L.priceTitle, { bold: true, size: 9.5 });
    w.row([L.beforeVat, f.vnd(d.capex.totalVnd - d.capex.vatVnd)], [420, 95]);
    w.row([L.vat, f.vnd(d.capex.vatVnd)], [420, 95]);
    if (d.capex.discountVnd > 0) w.row([L.discount, `−${f.vnd(d.capex.discountVnd)}`], [420, 95]);
    w.row([L.total, f.vnd(d.capex.totalVnd)], [420, 95], true);
    w.gap(4);
    for (const l of d.layout ?? []) {
      const plane = s.roofPlanes.find((r) => r.id === l.planeId);
      if (!plane) continue;
      const g = plane.geometry;
      const pts = g.kind === 'rect' ? [{ x: g.lengthM, y: g.widthM }] : g.points;
      w.roofLayout(plane, l.placements, L.layoutCaption(plane.label, l.placements.length, f.dec(Math.max(...pts.map((p) => p.x)), 1), f.dec(Math.max(...pts.map((p) => p.y)), 1)));
    }
    w.monthlyBars(d.energy.monthlyPvKwh, s.billing.monthlyKwh, { months: L.months, caption: (peak) => L.monthsCaption(f.kwh(peak)) });
    w.text(L.energyLine(f.kwh(d.energy.annualPvKwh), f.kwh(d.energy.annualSelfKwh), f.pct(d.energy.selfConsumptionRatio), f.kwh(d.energy.annualExportKwh)), { size: 8.5 });
    const co2 = s.esg?.perTier.find((x) => x.tier === o.tier)?.co2;
    if (co2 && s.esg) w.text(L.co2Line(f.dec(co2.tPerYear, 1), f.dec(co2.tOverYears, 0), co2.years, f.dec(s.esg.gridFactor.tCo2PerMWh, 4), s.esg.gridFactor.year), { size: 8.5 });
    if (d.energy.selfUseState !== 'VERIFIED') w.text(L.unverified, { size: 7.5, color: [0.45, 0.47, 0.5] });
    w.gap(3);
    w.text(L.cumTitle, { bold: true, size: 9.5 });
    let cum = -d.capex.totalVnd;
    const marks = new Map<number, number>();
    const n = d.finance.cashflowsVnd.length;
    d.finance.cashflowsVnd.forEach((cf, i) => { cum += cf; if ([1, 5, 10, 15, 20, 25, n].includes(i + 1)) marks.set(i + 1, cum); });
    w.row([...marks.keys()].map((y) => L.cumYear(y)), [...marks.keys()].map(() => 85), true);
    w.row([...marks.values()].map((v) => f.vnd(v)), [...marks.values()].map(() => 85));
    w.row([L.npv(n), f.vnd(d.finance.npvVnd)], [420, 95]);
  }

  // ---------- notes ----------
  w.newPage();
  w.heading(L.roofTitle);
  const cols = [110, 120, 55, 55, 60, 115];
  w.row(L.roofCols, cols, true);
  for (const r of s.roofPlanes) {
    const size = r.geometry.kind === 'rect' ? `${f.dec(r.geometry.lengthM, 1)} × ${f.dec(r.geometry.widthM, 1)} m` : `${r.geometry.points.length} ${locale === 'vi' ? 'điểm' : 'points'}`;
    w.row([r.label, size, `${r.tiltDeg}°`, `${r.azimuthDeg}°`, `${Math.round(r.shadingLoss * 100)}%`, L.measured[r.measurementSource] ?? r.measurementSource], cols);
  }
  w.heading(L.assumptionsTitle);
  w.text(L.assumptionsNote, { size: 8 });
  for (const a of s.assumptions) w.text(`• ${a}`, { indent: 6, size: 7.5 });
  if (s.missing_data.length) {
    w.heading(L.missingTitle);
    for (const m of s.missing_data) w.text(`• ${m}`, { indent: 6, size: 7.5 });
  }
  w.heading(L.risksTitle);
  for (const r of L.risks) w.text(`• ${r}`, { indent: 6, size: 8 });
  w.text(s.disclaimer === DISCLAIMER ? L.disclaimer : s.disclaimer, { size: 7.5, color: [0.35, 0.38, 0.4] });
  w.heading(L.docTitle);
  w.text(L.docLine(s.engine_version, `${s.pricebook.id} v${s.pricebook.version}`, `${s.tariff.id} v${s.tariff.version}`), { size: 7.5 });
  w.text(`${L.hash} (${q.canonicalization}): ${q.content_hash}`, { size: 7.5 });
  return doc.save({ useObjectStreams: false });
}
