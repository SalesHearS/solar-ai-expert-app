/**
 * EVN retail tariffs from Decision 2892/QĐ-BCT (Ministry of Industry and Trade, 31/10/2026), effective 01/11/2026.
 * Prices in VND/kWh excluding VAT, as published by the Government newspaper (baochinhphu.vn, "Chi tiết biểu giá
 * bán lẻ điện mới áp dụng từ ngày 1/11/2026") and cross-checked against lsvn.vn; EVN's own notice (Decision
 * 1305/QĐ-EVN, average 2,159.9037 VND/kWh) confirms the decision numbers and date.
 * Time-of-use frame: Decision 963/QĐ-BCT – peak 17:30–22:30 Mon–Sat (none on Sunday), off-peak 00:00–06:00 daily,
 * normal otherwise. The engine works in whole hours, so 17:00–18:00 counts as normal and 22:00–23:00 as peak.
 * VAT: 8% under the reduction to 31/12/2026 (Nghị quyết 204/2025/QH15, Nghị định 174/2025/NĐ-CP), then the 10%
 * standard rate from 01/01/2027. Every tariff loads UNREVIEWED: a CFO must confirm it (including VAT and whether
 * a customer's contract really uses this group) before it can price a quote.
 */
import type { Tariff } from '../engine/tariff';

export const EVN_DECISION = 'Quyết định 2892/QĐ-BCT (31/10/2026), hiệu lực 01/11/2026';
const SOURCE = `${EVN_DECISION}; khung giờ theo Quyết định 963/QĐ-BCT; nguồn: baochinhphu.vn, lsvn.vn, thuvienphapluat.vn, dulieuphapluat.vn (giá chưa gồm VAT)`;

export interface EvnFamily {
  family: string;
  label_vi: string;
  label_en: string;
  /** Section and item of the decision's schedule, e.g. "1.1.1". */
  item?: string;
  /** Sections 5–9: prices EVN sells to retail units (rural retailers, residential compounds, complexes,
   *  industrial-park operators, markets). Not an end customer's tariff, so never offered in the survey. */
  wholesale?: boolean;
  note?: string;
  tariff: { kind: 'tiered'; blocks: Array<{ upToKwh: number | null; vndPerKwh: number }> } | { kind: 'flat'; vndPerKwh: number } | { kind: 'tou'; normal: number; offPeak: number; peak: number };
}

export const EVN_FAMILIES: EvnFamily[] = [
  { family: 'EVN-SH', item: '4', label_vi: 'Sinh hoạt (bậc thang)', label_en: 'Residential (tiered)', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1901 }, { upToKwh: 200, vndPerKwh: 2289 }, { upToKwh: 400, vndPerKwh: 2894 }, { upToKwh: 700, vndPerKwh: 3456 }, { upToKwh: null, vndPerKwh: 3844 }] } },
  { family: 'EVN-SX-220', item: '1.1.1', label_vi: 'Sản xuất, từ 220 kV', label_en: 'Production, 220 kV and above', tariff: { kind: 'tou', normal: 1771, offPeak: 1101, peak: 3110 } },
  { family: 'EVN-SX-35', item: '1.1.2', label_vi: 'Sản xuất, trên 35 kV đến dưới 220 kV', label_en: 'Production, above 35 kV to below 220 kV', tariff: { kind: 'tou', normal: 1792, offPeak: 1123, peak: 3218 } },
  { family: 'EVN-SX-1', item: '1.2', label_vi: 'Sản xuất, trên 1 kV đến 35 kV', label_en: 'Production, above 1 kV to 35 kV', tariff: { kind: 'tou', normal: 1814, offPeak: 1166, peak: 3348 } },
  { family: 'EVN-SX-HA', item: '1.3', label_vi: 'Sản xuất, đến 1 kV (hạ áp)', label_en: 'Production, up to 1 kV', tariff: { kind: 'tou', normal: 1966, offPeak: 1274, peak: 3586 } },
  { family: 'EVN-HCSN-YT-TA', item: '2.1.1', label_vi: 'Cơ sở khám chữa bệnh, giáo dục, trên 1 kV', label_en: 'Healthcare and education, above 1 kV', tariff: { kind: 'flat', vndPerKwh: 1901 } },
  { family: 'EVN-HCSN-YT-HA', item: '2.1.2', label_vi: 'Cơ sở khám chữa bệnh, giáo dục, đến 1 kV', label_en: 'Healthcare and education, up to 1 kV', tariff: { kind: 'flat', vndPerKwh: 2030 } },
  { family: 'EVN-HCSN-CS-TA', item: '2.2.1', label_vi: 'Chiếu sáng công cộng, hành chính sự nghiệp, trên 1 kV', label_en: 'Public lighting and administration, above 1 kV', tariff: { kind: 'flat', vndPerKwh: 2095 } },
  { family: 'EVN-HCSN-CS-HA', item: '2.2.2', label_vi: 'Chiếu sáng công cộng, hành chính sự nghiệp, đến 1 kV', label_en: 'Public lighting and administration, up to 1 kV', tariff: { kind: 'flat', vndPerKwh: 2181 } },
  { family: 'EVN-KD-LT-TA', item: '3.1.1', label_vi: 'Kinh doanh lưu trú du lịch, trên 1 kV', label_en: 'Tourist accommodation, above 1 kV', tariff: { kind: 'tou', normal: 1814, offPeak: 1166, peak: 3348 } },
  { family: 'EVN-KD-LT-HA', item: '3.1.2', label_vi: 'Kinh doanh lưu trú du lịch, đến 1 kV', label_en: 'Tourist accommodation, up to 1 kV', tariff: { kind: 'tou', normal: 1966, offPeak: 1274, peak: 3586 } },
  { family: 'EVN-KD-SAC-TA', item: '3.2.1', label_vi: 'Trạm sạc xe điện, trên 1 kV', label_en: 'EV charging, above 1 kV', tariff: { kind: 'tou', normal: 2549, offPeak: 1534, peak: 3758 } },
  { family: 'EVN-KD-SAC-HA', item: '3.2.2', label_vi: 'Trạm sạc xe điện, đến 1 kV', label_en: 'EV charging, up to 1 kV', tariff: { kind: 'tou', normal: 2700, offPeak: 1620, peak: 4212 } },
  { family: 'EVN-KD-TA', item: '3.3.1', label_vi: 'Kinh doanh khác, trên 1 kV', label_en: 'Other business, above 1 kV', tariff: { kind: 'tou', normal: 2829, offPeak: 1577, peak: 4924 } },
  { family: 'EVN-KD-HA', item: '3.3.2', label_vi: 'Kinh doanh khác, đến 1 kV', label_en: 'Other business, up to 1 kV', tariff: { kind: 'tou', normal: 3089, offPeak: 1880, peak: 5313 } },
  // Sections 5–9: prices to retail units (wholesale to distributors), kept complete for the CFO; not for quotes.
  { family: 'EVN-BL-NT-SH', item: '5.1', wholesale: true, label_vi: 'Bán cho đơn vị bán lẻ điện nông thôn: sinh hoạt (bậc thang)', label_en: 'Rural retail units: residential (tiered)', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1582 }, { upToKwh: 200, vndPerKwh: 1795 }, { upToKwh: 400, vndPerKwh: 2236 }, { upToKwh: 700, vndPerKwh: 2754 }, { upToKwh: null, vndPerKwh: 3142 }] } },
  { family: 'EVN-BL-NT-KHAC', item: '5.2', wholesale: true, label_vi: 'Bán cho đơn vị bán lẻ điện nông thôn: mục đích khác', label_en: 'Rural retail units: other purposes', tariff: { kind: 'flat', vndPerKwh: 1719 } },
  { family: 'EVN-BL-TT-P-BAN', item: '6.1.1.1', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (phường), trạm biến áp của bên bán: sinh hoạt', label_en: 'Residential compounds (ward), seller-owned transformer: residential', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1773 }, { upToKwh: 200, vndPerKwh: 2085 }, { upToKwh: 400, vndPerKwh: 2651 }, { upToKwh: 700, vndPerKwh: 3207 }, { upToKwh: null, vndPerKwh: 3595 }] } },
  { family: 'EVN-BL-TT-P-MUA', item: '6.1.1.2', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (phường), trạm biến áp của bên mua: sinh hoạt', label_en: 'Residential compounds (ward), buyer-owned transformer: residential', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1746 }, { upToKwh: 200, vndPerKwh: 2023 }, { upToKwh: 400, vndPerKwh: 2570 }, { upToKwh: 700, vndPerKwh: 3137 }, { upToKwh: null, vndPerKwh: 3525 }] } },
  { family: 'EVN-BL-TT-P-KHAC', item: '6.1.2', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (phường): mục đích khác', label_en: 'Residential compounds (ward): other purposes', tariff: { kind: 'flat', vndPerKwh: 1734 } },
  { family: 'EVN-BL-TT-X-BAN', item: '6.2.1.1', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (xã), trạm biến áp của bên bán: sinh hoạt', label_en: 'Residential compounds (commune), seller-owned transformer: residential', note: 'Giá tại xã chỉ áp dụng đến lần điều chỉnh giá bình quân đầu tiên sau thời hạn 12 tháng theo điểm b khoản 2 Điều 20 Thông tư 60/2025/TT-BCT.', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1711 }, { upToKwh: 200, vndPerKwh: 1977 }, { upToKwh: 400, vndPerKwh: 2515 }, { upToKwh: 700, vndPerKwh: 3040 }, { upToKwh: null, vndPerKwh: 3428 }] } },
  { family: 'EVN-BL-TT-X-MUA', item: '6.2.1.2', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (xã), trạm biến áp của bên mua: sinh hoạt', label_en: 'Residential compounds (commune), buyer-owned transformer: residential', note: 'Giá tại xã chỉ áp dụng đến lần điều chỉnh giá bình quân đầu tiên sau thời hạn 12 tháng theo điểm b khoản 2 Điều 20 Thông tư 60/2025/TT-BCT.', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1683 }, { upToKwh: 200, vndPerKwh: 1933 }, { upToKwh: 400, vndPerKwh: 2409 }, { upToKwh: 700, vndPerKwh: 2936 }, { upToKwh: null, vndPerKwh: 3324 }] } },
  { family: 'EVN-BL-TT-X-KHAC', item: '6.2.2', wholesale: true, label_vi: 'Khu tập thể, cụm dân cư (xã): mục đích khác', label_en: 'Residential compounds (commune): other purposes', note: 'Giá tại xã chỉ áp dụng đến lần điều chỉnh giá bình quân đầu tiên sau thời hạn 12 tháng theo điểm b khoản 2 Điều 20 Thông tư 60/2025/TT-BCT.', tariff: { kind: 'flat', vndPerKwh: 1734 } },
  { family: 'EVN-BL-TH-SH', item: '7.1', wholesale: true, label_vi: 'Tổ hợp thương mại - dịch vụ - sinh hoạt: sinh hoạt', label_en: 'Commercial-service-residential complexes: residential', tariff: { kind: 'tiered', blocks: [{ upToKwh: 100, vndPerKwh: 1865 }, { upToKwh: 200, vndPerKwh: 2244 }, { upToKwh: 400, vndPerKwh: 2838 }, { upToKwh: 700, vndPerKwh: 3390 }, { upToKwh: null, vndPerKwh: 3778 }] } },
  { family: 'EVN-BL-TH-KHAC', item: '7.2', wholesale: true, label_vi: 'Tổ hợp thương mại - dịch vụ - sinh hoạt: mục đích khác', label_en: 'Commercial-service-residential complexes: other purposes', tariff: { kind: 'tou', normal: 2929, offPeak: 1782, peak: 5037 } },
  { family: 'EVN-BL-KCN-110-100', item: '8.1.1', wholesale: true, label_vi: 'Khu, cụm công nghiệp: thanh cái 110 kV, tổng công suất MBA trên 100 MVA', label_en: 'Industrial parks: 110 kV busbar, transformers above 100 MVA', tariff: { kind: 'tou', normal: 1726, offPeak: 1095, peak: 3150 } },
  { family: 'EVN-BL-KCN-110-50', item: '8.1.2', wholesale: true, label_vi: 'Khu, cụm công nghiệp: thanh cái 110 kV, tổng công suất MBA từ 50 đến 100 MVA', label_en: 'Industrial parks: 110 kV busbar, transformers 50 to 100 MVA', tariff: { kind: 'tou', normal: 1719, offPeak: 1062, peak: 3137 } },
  { family: 'EVN-BL-KCN-110-0', item: '8.1.3', wholesale: true, label_vi: 'Khu, cụm công nghiệp: thanh cái 110 kV, tổng công suất MBA dưới 50 MVA', label_en: 'Industrial parks: 110 kV busbar, transformers below 50 MVA', tariff: { kind: 'tou', normal: 1711, offPeak: 1057, peak: 3118 } },
  { family: 'EVN-BL-KCN-TA-22', item: '8.2.1', wholesale: true, label_vi: 'Khu, cụm công nghiệp: phía trung áp, từ 22 kV đến dưới 110 kV', label_en: 'Industrial parks: medium-voltage side, 22 kV to below 110 kV', tariff: { kind: 'tou', normal: 1782, offPeak: 1144, peak: 3285 } },
  { family: 'EVN-BL-KCN-TA-6', item: '8.2.2', wholesale: true, label_vi: 'Khu, cụm công nghiệp: phía trung áp, từ 6 kV đến dưới 22 kV', label_en: 'Industrial parks: medium-voltage side, 6 kV to below 22 kV', tariff: { kind: 'tou', normal: 1782, offPeak: 1144, peak: 3285 } },
  { family: 'EVN-BL-CHO', item: '9', wholesale: true, label_vi: 'Bán cho đơn vị bán lẻ điện tại chợ', label_en: 'Retail units at markets', tariff: { kind: 'flat', vndPerKwh: 2762 } },
];

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The 963/QĐ-BCT frame in whole hours (see file header). */
export function touBands(p: { normal: number; offPeak: number; peak: number }) {
  return [
    { name: 'thấp điểm', vndPerKwh: p.offPeak, hours: range(0, 5), days: 'all' as const },
    { name: 'bình thường', vndPerKwh: p.normal, hours: [...range(6, 17), 23], days: 'mon-sat' as const },
    { name: 'cao điểm', vndPerKwh: p.peak, hours: range(18, 22), days: 'mon-sat' as const },
    { name: 'bình thường', vndPerKwh: p.normal, hours: range(6, 23), days: 'sun' as const },
  ];
}

export const VAT_PERIODS = [
  { suffix: 'vat8', vatRate: 0.08, effectiveFrom: '2026-11-01', effectiveTo: '2026-12-31' as string | null, note: 'VAT 8% (giảm thuế đến 31/12/2026)' },
  { suffix: 'vat10', vatRate: 0.1, effectiveFrom: '2027-01-01', effectiveTo: null as string | null, note: 'VAT 10% (thuế suất thông thường từ 01/01/2027)' },
];

/** One unreviewed tariff per family and VAT period. Doc id = tariff id. */
export function evnTariffs(): Array<{ family: string; item: string; wholesale: boolean; label_vi: string; label_en: string; tariff: Tariff }> {
  return EVN_FAMILIES.flatMap((f) => VAT_PERIODS.map((v) => {
    const base = {
      id: `${f.family}-2892-${v.suffix}`, version: `2892-${v.suffix}`, customerCategory: f.label_vi, currency: 'VND' as const, vatRate: v.vatRate,
      effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo, sourceDocument: `${SOURCE}; mục ${f.item ?? '?'}; ${v.note}${f.note ? `; ${f.note}` : ''}`, reviewedBy: null, demo: false,
    };
    const tariff: Tariff = f.tariff.kind === 'tiered' ? { ...base, kind: 'tiered', blocks: f.tariff.blocks }
      : f.tariff.kind === 'flat' ? { ...base, kind: 'flat', vndPerKwh: f.tariff.vndPerKwh }
      : { ...base, kind: 'tou', bands: touBands(f.tariff) };
    return { family: f.family, item: f.item ?? '', wholesale: !!f.wholesale, label_vi: f.label_vi, label_en: f.label_en, tariff };
  }));
}
