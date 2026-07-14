import {
  parseAfterHoursTargets,
  validateAfterHoursTargets,
  pickTargets,
} from './after-hours.util';

describe('parseAfterHoursTargets', () => {
  it('returns null for empty/invalid input', () => {
    expect(parseAfterHoursTargets(null)).toBeNull();
    expect(parseAfterHoursTargets(undefined)).toBeNull();
    expect(parseAfterHoursTargets({})).toBeNull();
    expect(parseAfterHoursTargets('nope')).toBeNull();
    expect(parseAfterHoursTargets(42)).toBeNull();
  });

  it('parses a full contract-shaped config', () => {
    const parsed = parseAfterHoursTargets({
      critical: { frt: 5, rt: 240 },
      high: { frt: 15, rt: 960 },
      medium: { frt: 'next_business_day', rt: 2160 },
      low: { frt: 'next_business_day', rt: 28800 },
    });
    expect(parsed).toEqual({
      critical: { frt: 5, rt: 240 },
      high: { frt: 15, rt: 960 },
      medium: { frt: 'next_business_day', rt: 2160 },
      low: { frt: 'next_business_day', rt: 28800 },
    });
  });

  it('keeps valid buckets and drops malformed ones', () => {
    const parsed = parseAfterHoursTargets({
      high: { frt: 15, rt: 960 },
      medium: { frt: 'tomorrow-ish', rt: 2160 }, // bad frt keyword
      low: { frt: 60 }, // missing rt
      critical: { frt: 0, rt: 240 }, // frt < 1
    });
    expect(parsed).toEqual({ high: { frt: 15, rt: 960 } });
  });

  it('rounds fractional minutes', () => {
    expect(parseAfterHoursTargets({ high: { frt: 15.6, rt: 960.4 } })).toEqual({
      high: { frt: 16, rt: 960 },
    });
  });
});

describe('validateAfterHoursTargets', () => {
  it('accepts null/undefined and a valid config', () => {
    expect(() => validateAfterHoursTargets(null)).not.toThrow();
    expect(() => validateAfterHoursTargets(undefined)).not.toThrow();
    expect(() =>
      validateAfterHoursTargets({
        high: { frt: 15, rt: 960 },
        medium: { frt: 'next_business_day', rt: 2160 },
      }),
    ).not.toThrow();
    expect(() => validateAfterHoursTargets({})).not.toThrow();
  });

  it('rejects non-objects and unknown priorities', () => {
    expect(() => validateAfterHoursTargets([])).toThrow(/must be an object/);
    expect(() => validateAfterHoursTargets({ urgent: { frt: 5, rt: 60 } })).toThrow(
      /unknown priority/,
    );
  });

  it('rejects invalid rt / frt values', () => {
    expect(() => validateAfterHoursTargets({ high: { frt: 15, rt: 0 } })).toThrow(/rt must be/);
    expect(() => validateAfterHoursTargets({ high: { frt: 15 } })).toThrow(/rt must be/);
    expect(() => validateAfterHoursTargets({ high: { frt: 'someday', rt: 960 } })).toThrow(
      /frt must be/,
    );
    expect(() => validateAfterHoursTargets({ high: { rt: 960 } })).toThrow(/frt must be/);
  });

  it('rejects numeric FRT >= RT', () => {
    expect(() => validateAfterHoursTargets({ high: { frt: 960, rt: 960 } })).toThrow(
      /FRT must be less than RT/,
    );
  });
});

describe('pickTargets', () => {
  const inHours = { frt: 240, rt: 2160 };
  const afterHours = { medium: { frt: 'next_business_day' as const, rt: 2160 } };

  it('raised in business hours -> in-hours targets', () => {
    expect(pickTargets(inHours, afterHours, 'medium', true)).toBe(inHours);
  });

  it('raised after hours with a configured bucket -> after-hours targets', () => {
    expect(pickTargets(inHours, afterHours, 'medium', false)).toEqual({
      frt: 'next_business_day',
      rt: 2160,
    });
  });

  it('raised after hours without a bucket (or without config) -> in-hours targets', () => {
    expect(pickTargets(inHours, afterHours, 'high', false)).toBe(inHours);
    expect(pickTargets(inHours, null, 'medium', false)).toBe(inHours);
  });
});
