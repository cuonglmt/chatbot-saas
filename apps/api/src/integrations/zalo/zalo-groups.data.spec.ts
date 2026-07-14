import { parseSystemFromGroupName } from './zalo-groups.data';

describe('parseSystemFromGroupName', () => {
  it('reads the leading system tag', () => {
    expect(parseSystemFromGroupName('[STM][ICD-SLG] Hỗ trợ hệ thống')).toBe('STM');
    expect(parseSystemFromGroupName('[SWM] [FISA-SLG]')).toBe('SWM'); // space before customer bracket
    expect(parseSystemFromGroupName('[STM] [SBC Miền Đông - SLG] Hỗ trợ')).toBe('STM');
  });

  it('maps known aliases (WMS → SWM)', () => {
    expect(parseSystemFromGroupName('[WMS]-[NAM KHÔI - SLG]')).toBe('SWM');
    expect(parseSystemFromGroupName('[wms] [x]')).toBe('SWM'); // case-insensitive
  });

  it('only the LEADING bracket is authoritative (customer-first name → null)', () => {
    // Names are conventionally [SYSTEM] [CUSTOMER]; an incidental later system bracket must
    // NOT win, or a group whose real system differs would be mis-scoped.
    expect(parseSystemFromGroupName('[VITA] [STM] Hỗ trợ hệ thống')).toBeNull();
    expect(parseSystemFromGroupName('[COYOTE] [SWM] Hỗ trợ')).toBeNull();
  });

  it('returns null for stray tags left to fallback (SSM/SOM)', () => {
    expect(parseSystemFromGroupName('[SSM] [HOÀNG PHÚ - SLG] Hỗ Trợ')).toBeNull();
    expect(parseSystemFromGroupName('[SOM] [VITA] Hỗ trợ hệ thống')).toBeNull();
  });

  it('returns null when the first bracket is a customer name, not a system', () => {
    expect(parseSystemFromGroupName('[SYNGENTA- SLG] Hỗ trợ STM_SWM')).toBeNull();
    expect(parseSystemFromGroupName('[ABI - SLG] Hỗ trợ tích hợp')).toBeNull();
  });

  it('returns null for no bracket / empty / nullish', () => {
    expect(parseSystemFromGroupName('SLG & BAN KD - PB PHÚ MỸ')).toBeNull();
    expect(parseSystemFromGroupName('')).toBeNull();
    expect(parseSystemFromGroupName(null)).toBeNull();
    expect(parseSystemFromGroupName(undefined)).toBeNull();
  });
});
