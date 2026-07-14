import { isLowValue, normalizedTitleKey, stripDiacritics } from './low-value.util';

describe('stripDiacritics', () => {
  it('strips Vietnamese diacritics including đ/Đ', () => {
    expect(stripDiacritics('cám ơn đội Đà Nẵng')).toBe('cam on doi Da Nang');
  });
});

describe('isLowValue', () => {
  it('flags pleasantries', () => {
    expect(isLowValue('cám ơn nhé!')).toBe(true);
    expect(isLowValue('ok rồi em nhé thanks')).toBe(true);
    expect(isLowValue('dạ vâng ạ')).toBe(true);
  });

  it('flags mention-only and too-short messages', () => {
    expect(isLowValue('[@2000189048102850981]')).toBe(true);
    expect(isLowValue('@thuc ơi')).toBe(true);
    expect(isLowValue('020')).toBe(true);
    expect(isLowValue('')).toBe(true);
  });

  it('keeps real knowledge', () => {
    expect(isLowValue('Vào menu Nhập kho → chọn Receipt → bấm Confirm để hoàn tất phiếu')).toBe(false);
    expect(isLowValue('Lỗi 404 khi mở phiếu soạn tổng, cần xoá cache trình duyệt')).toBe(false);
  });
});

describe('normalizedTitleKey', () => {
  it('normalizes case, diacritics, punctuation', () => {
    expect(normalizedTitleKey('Cách tạo phiếu NHẬP kho?')).toBe(normalizedTitleKey('cach tao phieu nhap kho'));
  });
});
