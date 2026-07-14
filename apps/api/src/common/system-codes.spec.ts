import { canonicalizeSystemTags } from './system-codes';

describe('canonicalizeSystemTags', () => {
  it('uppercases system-code tags regardless of input case', () => {
    expect(canonicalizeSystemTags(['stm'])).toEqual(['STM']);
    expect(canonicalizeSystemTags(['Swm', 'cos'])).toEqual(['SWM', 'COS']);
  });

  it('leaves non-system tags untouched', () => {
    expect(canonicalizeSystemTags(['Training', 'learned', 'FAQ'])).toEqual([
      'Training',
      'learned',
      'FAQ',
    ]);
  });

  it('normalizes only the system tag in a mixed array, preserving order', () => {
    expect(canonicalizeSystemTags(['stm', 'Training'])).toEqual(['STM', 'Training']);
  });

  it('handles an empty array', () => {
    expect(canonicalizeSystemTags([])).toEqual([]);
  });
});
