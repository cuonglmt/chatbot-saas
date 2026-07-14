import {
  parseAlertConfig,
  validateAlertConfig,
  DEFAULT_THRESHOLDS,
  DEFAULT_STATES,
} from './alert-config.util';

describe('parseAlertConfig', () => {
  it('returns full defaults for empty/invalid input', () => {
    for (const raw of [undefined, null, {}, 'nope', 42]) {
      const cfg = parseAlertConfig(raw as unknown);
      expect(cfg.thresholds).toEqual(DEFAULT_THRESHOLDS);
      expect(cfg.states).toEqual(DEFAULT_STATES);
      expect(cfg.notifyOn).toEqual(['at_risk', 'breached']);
      expect(cfg.channels).toEqual({ inApp: true, email: false, slack: false });
      expect(cfg.count247).toEqual([]);
    }
  });

  it('default thresholds reproduce the legacy ≤120-minute rule for every priority', () => {
    const cfg = parseAlertConfig({});
    for (const p of ['critical', 'high', 'medium', 'low'] as const) {
      expect(cfg.thresholds[p]).toEqual({ mode: 'minutes', warnAt: 120 });
    }
  });

  it('merges partial overrides over defaults', () => {
    const cfg = parseAlertConfig({
      thresholds: { high: { mode: 'minutes', warnAt: 30 } },
      states: { at_risk: { label: 'Cần chú ý', color: '#ffaa00' } },
      channels: { email: true },
      notifyOn: ['breached'],
      count247: ['critical', 'high'],
    });
    expect(cfg.thresholds.high).toEqual({ mode: 'minutes', warnAt: 30 });
    expect(cfg.thresholds.medium).toEqual(DEFAULT_THRESHOLDS.medium); // untouched
    expect(cfg.states.at_risk).toEqual({ label: 'Cần chú ý', color: '#ffaa00' });
    expect(cfg.channels).toEqual({ inApp: true, email: true, slack: false });
    expect(cfg.notifyOn).toEqual(['breached']);
    expect(cfg.count247).toEqual(['critical', 'high']);
  });

  it('clamps percent thresholds to 1..99 and minutes to >=1', () => {
    const cfg = parseAlertConfig({
      thresholds: {
        critical: { mode: 'percent', warnAt: 250 },
        low: { mode: 'minutes', warnAt: -5 },
      },
    });
    expect(cfg.thresholds.critical.warnAt).toBe(99);
    expect(cfg.thresholds.low.warnAt).toBe(1);
  });

  it('ignores invalid colors and bad notifyOn entries', () => {
    const cfg = parseAlertConfig({
      states: { breached: { color: 'red' } },
      notifyOn: ['at_risk', 'garbage'],
    });
    expect(cfg.states.breached.color).toBe(DEFAULT_STATES.breached.color);
    expect(cfg.notifyOn).toEqual(['at_risk']);
  });
});

describe('validateAlertConfig', () => {
  it('accepts null/valid configs', () => {
    expect(() => validateAlertConfig(null)).not.toThrow();
    expect(() =>
      validateAlertConfig({ thresholds: { high: { mode: 'percent', warnAt: 80 } } }),
    ).not.toThrow();
  });

  it('rejects out-of-range percent and bad mode', () => {
    expect(() =>
      validateAlertConfig({ thresholds: { high: { mode: 'percent', warnAt: 0 } } }),
    ).toThrow(/between 1 and 99/);
    expect(() =>
      validateAlertConfig({ thresholds: { high: { mode: 'weird', warnAt: 5 } } }),
    ).toThrow(/percent.*minutes/);
  });

  it('rejects invalid hex colors', () => {
    expect(() => validateAlertConfig({ states: { at_risk: { color: 'orange' } } })).toThrow(/hex/);
  });

  it('rejects bad notifyOn / count247 / channels', () => {
    expect(() => validateAlertConfig({ notifyOn: ['danger'] })).toThrow(/notifyOn/);
    expect(() => validateAlertConfig({ count247: ['urgent'] })).toThrow(/count247/);
    expect(() => validateAlertConfig({ channels: { inApp: 'yes' } })).toThrow(/channels\.inApp/);
  });

  it('accepts valid notifyOn / count247 / channels', () => {
    expect(() =>
      validateAlertConfig({
        notifyOn: ['breached'],
        count247: ['critical', 'high'],
        channels: { inApp: true, email: false },
      }),
    ).not.toThrow();
  });

  it('rejects a non-numeric warnAt', () => {
    expect(() =>
      validateAlertConfig({ thresholds: { high: { mode: 'minutes', warnAt: 'x' } } }),
    ).toThrow(/warnAt must be a number/);
  });

  it('rejects a minutes warnAt below 1', () => {
    expect(() =>
      validateAlertConfig({ thresholds: { high: { mode: 'minutes', warnAt: 0 } } }),
    ).toThrow(/≥ 1/);
  });

  it('rejects channels that is not an object', () => {
    expect(() => validateAlertConfig({ channels: 'nope' })).toThrow(/channels must be an object/);
  });
});
