import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../src/i18n';
import { tx, txAll } from '../../src/i18n/stored';

describe('display-time translation of stored English text', () => {
  afterEach(() => setLocale('en'));

  it('leaves text unchanged in English', () => {
    setLocale('en');
    expect(tx('Lead created')).toBe('Lead created');
  });

  it('translates activity lines, follow-up notes and statuses', () => {
    setLocale('vi');
    expect(tx('Lead created')).toBe('Tạo khách hàng');
    expect(tx('Status surveyed → quoted')).toBe('Trạng thái Đã khảo sát → Đã báo giá');
    expect(tx('Auto: call back about quote SAE-1-V1')).toBe('Tự động: gọi lại khách về báo giá SAE-1-V1');
    expect(tx('Quote SAE-1-V1 issued (SHA-256 98db83dffa3a…)')).toBe('Phát hành báo giá SAE-1-V1 (SHA-256 98db83dffa3a…)');
  });

  it('translates engine issues, keeping a roof label prefix', () => {
    setLocale('vi');
    expect(tx('Only 1 bill(s) provided; 12 are recommended. Missing months are estimated.')).toBe('Mới có 1 hóa đơn; nên có 12. Các tháng thiếu đang được ước tính.');
    expect(tx('Roof 1: no PV yield source (PVGIS or sourced manual figure).')).toBe('Roof 1: chưa có sản lượng điện mặt trời (lấy từ dữ liệu nắng hoặc nhập tay có nguồn).');
    expect(tx('Mái sau: Tilt must be between 0° and 90°.')).toBe('Mái sau: Độ nghiêng phải từ 0° đến 90°.');
  });

  it('translates CFO policy reasons one by one and inside a notification body', () => {
    setLocale('vi');
    const reasons = ['economy: discount 11.41% is above the 5% limit.', 'economy: margin 9.73% is below the 10% floor.'];
    expect(txAll(reasons)).toBe('Tiết kiệm: giảm 11.41%, vượt giới hạn 5%. Tiết kiệm: biên lợi nhuận 9.73%, dưới mức sàn 10%.');
    expect(tx(`Khách A: ${reasons.join(' ')}`)).toBe('Khách A: Tiết kiệm: giảm 11.41%, vượt giới hạn 5%. Tiết kiệm: biên lợi nhuận 9.73%, dưới mức sàn 10%.');
  });

  it('translates a blocked quote with several reasons', () => {
    setLocale('vi');
    expect(tx('Quote blocked: A discount needs a reason (at least 5 characters).; No pricebook selected: quote blocked.'))
      .toBe('Chưa phát hành được báo giá: Cần ghi lý do giảm giá (ít nhất 5 ký tự).; Chưa chọn bảng giá: chưa phát hành được báo giá.');
  });

  it('shows unknown text unchanged', () => {
    setLocale('vi');
    expect(tx('Something new from a later engine.')).toBe('Something new from a later engine.');
  });
});
