import { sanitizeZaloText } from './zalo-text.util';

describe('sanitizeZaloText', () => {
  it('strips mention tokens', () => {
    expect(sanitizeZaloText('[@2000189048102850981] xem giúp kho 020')).toBe('xem giúp kho 020');
  });

  it('strips media placeholders (both accented and ASCII variants)', () => {
    expect(sanitizeZaloText('[Hình ảnh] [Hinh anh] [Sticker] lỗi phiếu nhập')).toBe('lỗi phiếu nhập');
  });

  it('drops to empty string when the message was only mention/media noise', () => {
    expect(sanitizeZaloText('[Hình ảnh] [@2000189048102850981]')).toBe('');
    expect(sanitizeZaloText('[Sticker]')).toBe('');
  });

  it('strips [File]/[Vi tri] markers but keeps meaningful suffixes', () => {
    expect(sanitizeZaloText('[File] bao-cao-ton-kho.xlsx')).toBe('bao-cao-ton-kho.xlsx');
  });

  it('collapses whitespace and preserves newlines between lines', () => {
    expect(sanitizeZaloText('dòng 1  [@123]  \n  [Hình ảnh] dòng 2')).toBe('dòng 1\ndòng 2');
  });

  it('handles null/undefined/empty', () => {
    expect(sanitizeZaloText(null)).toBe('');
    expect(sanitizeZaloText(undefined)).toBe('');
    expect(sanitizeZaloText('')).toBe('');
  });
});
