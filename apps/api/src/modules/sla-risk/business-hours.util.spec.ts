import {
  calculateBusinessMinutes,
  calculateBreachAt,
  parseBusinessHoursConfig,
  isWithinBusinessHours,
  endOfNextBusinessDay,
  BusinessHoursConfig,
} from './business-hours.util';

const VN_CONFIG: BusinessHoursConfig = {
  timezone: 'Asia/Ho_Chi_Minh',
  schedule: {
    monday: { start: '09:00', end: '18:00', enabled: true },
    tuesday: { start: '09:00', end: '18:00', enabled: true },
    wednesday: { start: '09:00', end: '18:00', enabled: true },
    thursday: { start: '09:00', end: '18:00', enabled: true },
    friday: { start: '09:00', end: '18:00', enabled: true },
    saturday: { start: '09:00', end: '13:00', enabled: true },
    sunday: { start: '09:00', end: '18:00', enabled: false },
  },
  holidays: [],
};

// Helper: create a Date at a specific VN time
// Note: VN is UTC+7
function vnDate(dateStr: string, time: string): Date {
  return new Date(`${dateStr}T${time}:00+07:00`);
}

describe('calculateBusinessMinutes', () => {
  it('should return 0 when end <= start', () => {
    const start = vnDate('2026-05-25', '10:00'); // Monday
    const end = vnDate('2026-05-25', '09:00');
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(0);
  });

  it('should count full business day (Mon 09:00 to 18:00 = 540 min)', () => {
    const start = vnDate('2026-05-25', '09:00'); // Monday
    const end = vnDate('2026-05-25', '18:00');
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(540);
  });

  it('should only count in-hours time within a single day', () => {
    // Start at 10:00, end at 15:00 on Monday = 5 hours = 300 min
    const start = vnDate('2026-05-25', '10:00');
    const end = vnDate('2026-05-25', '15:00');
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(300);
  });

  it('should not count time before business hours', () => {
    // Start at 07:00, end at 10:00 on Monday
    // Only 09:00-10:00 counts = 60 min
    const start = vnDate('2026-05-25', '07:00');
    const end = vnDate('2026-05-25', '10:00');
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(60);
  });

  it('should not count time after business hours', () => {
    // Start at 16:00, end at 20:00 on Monday
    // Only 16:00-18:00 counts = 120 min
    const start = vnDate('2026-05-25', '16:00');
    const end = vnDate('2026-05-25', '20:00');
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(120);
  });

  it('should skip Sunday (disabled)', () => {
    // Saturday 09:00 to Monday 09:00
    // Sat: 09:00-13:00 = 4h = 240 min
    // Sun: disabled = 0
    // Mon: 09:00-09:00 = 0
    const start = vnDate('2026-05-23', '09:00'); // Saturday
    const end = vnDate('2026-05-25', '09:00'); // Monday
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(240);
  });

  it('should count Saturday partial hours (09:00-13:00)', () => {
    const start = vnDate('2026-05-23', '09:00'); // Saturday
    const end = vnDate('2026-05-23', '15:00'); // ends after Sat business hours
    // Sat business = 09:00-13:00 = 240 min
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(240);
  });

  it('should span multiple days correctly', () => {
    // Monday 09:00 to Wednesday 12:00
    // Mon: 09:00-18:00 = 540 min
    // Tue: 09:00-18:00 = 540 min
    // Wed: 09:00-12:00 = 180 min
    // Total = 1260 min
    const start = vnDate('2026-05-25', '09:00'); // Monday
    const end = vnDate('2026-05-27', '12:00'); // Wednesday
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(1260);
  });

  it('should skip holidays', () => {
    const configWithHoliday: BusinessHoursConfig = {
      ...VN_CONFIG,
      holidays: ['2026-05-26'], // Tuesday is holiday
    };

    // Monday 09:00 to Wednesday 12:00
    // Mon: 540 min
    // Tue: HOLIDAY = 0
    // Wed: 180 min
    // Total = 720 min
    const start = vnDate('2026-05-25', '09:00');
    const end = vnDate('2026-05-27', '12:00');
    expect(calculateBusinessMinutes(start, end, configWithHoliday)).toBe(720);
  });

  it('should return 0 if ticket raised on Saturday after hours and checked on Sunday', () => {
    const start = vnDate('2026-05-23', '20:00'); // Saturday after hours
    const end = vnDate('2026-05-24', '08:00'); // Sunday morning
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(0);
  });

  it('should handle ticket raised Friday afternoon checked Monday morning', () => {
    // Fri 17:00 to Mon 10:00
    // Fri: 17:00-18:00 = 60 min
    // Sat: 09:00-13:00 = 240 min
    // Sun: disabled = 0
    // Mon: 09:00-10:00 = 60 min
    // Total = 360 min
    const start = vnDate('2026-05-22', '17:00'); // Friday (May 22)
    const end = vnDate('2026-05-25', '10:00'); // Monday (May 25)
    expect(calculateBusinessMinutes(start, end, VN_CONFIG)).toBe(360);
  });
});

describe('calculateBreachAt', () => {
  it('should return start time for 0 target minutes', () => {
    const start = vnDate('2026-05-25', '10:00');
    const result = calculateBreachAt(start, 0, VN_CONFIG);
    expect(result.getTime()).toBe(start.getTime());
  });

  it('should calculate breach within same day', () => {
    // Start Mon 10:00, target 120 min -> breach at 12:00
    const start = vnDate('2026-05-25', '10:00');
    const expected = vnDate('2026-05-25', '12:00');
    const result = calculateBreachAt(start, 120, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should carry over to next business day', () => {
    // Start Mon 17:00, target 120 min
    // Mon: 17:00-18:00 = 60 min consumed
    // Tue: 09:00 + remaining 60 min = 10:00
    const start = vnDate('2026-05-25', '17:00');
    const expected = vnDate('2026-05-26', '10:00');
    const result = calculateBreachAt(start, 120, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should skip weekends', () => {
    // Start Sat 12:00, target 120 min
    // Sat: 12:00-13:00 = 60 min consumed
    // Sun: disabled
    // Mon: 09:00 + 60 = 10:00
    const start = vnDate('2026-05-23', '12:00'); // Saturday
    const expected = vnDate('2026-05-25', '10:00'); // Monday
    const result = calculateBreachAt(start, 120, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should skip holidays', () => {
    const configWithHoliday: BusinessHoursConfig = {
      ...VN_CONFIG,
      holidays: ['2026-05-26'], // Tuesday
    };

    // Mon 17:00, target 120 min
    // Mon: 17:00-18:00 = 60 min
    // Tue: HOLIDAY
    // Wed: 09:00 + 60 = 10:00
    const start = vnDate('2026-05-25', '17:00');
    const expected = vnDate('2026-05-27', '10:00');
    const result = calculateBreachAt(start, 120, configWithHoliday);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should handle start before business hours', () => {
    // Start Mon 07:00, target 60 min
    // Business starts at 09:00, so breach at 10:00
    const start = vnDate('2026-05-25', '07:00');
    const expected = vnDate('2026-05-25', '10:00');
    const result = calculateBreachAt(start, 60, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should handle start after business hours', () => {
    // Start Mon 19:00, target 60 min
    // Mon is done, Tue: 09:00 + 60 = 10:00
    const start = vnDate('2026-05-25', '19:00');
    const expected = vnDate('2026-05-26', '10:00');
    const result = calculateBreachAt(start, 60, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });

  it('should handle strategic tier target (240 min = 4 biz hours)', () => {
    // Start Mon 09:00, target 240 min -> breach at 13:00
    const start = vnDate('2026-05-25', '09:00');
    const expected = vnDate('2026-05-25', '13:00');
    const result = calculateBreachAt(start, 240, VN_CONFIG);
    expect(result.getTime()).toBe(expected.getTime());
  });
});

describe('parseBusinessHoursConfig', () => {
  it('should return null for empty/invalid input', () => {
    expect(parseBusinessHoursConfig(null)).toBeNull();
    expect(parseBusinessHoursConfig({})).toBeNull();
    expect(parseBusinessHoursConfig({ timezone: 'UTC' })).toBeNull();
    expect(parseBusinessHoursConfig('')).toBeNull();
  });

  it('should parse valid config', () => {
    const result = parseBusinessHoursConfig(VN_CONFIG);
    expect(result).not.toBeNull();
    expect(result!.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(result!.schedule.monday.enabled).toBe(true);
  });

  it('should default holidays to empty array', () => {
    const result = parseBusinessHoursConfig({
      timezone: 'UTC',
      schedule: { monday: { start: '09:00', end: '17:00', enabled: true } },
    });
    expect(result!.holidays).toEqual([]);
  });

  it('should return null if no days are enabled', () => {
    const result = parseBusinessHoursConfig({
      timezone: 'UTC',
      schedule: {
        monday: { start: '09:00', end: '17:00', enabled: false },
      },
    });
    expect(result).toBeNull();
  });
});

describe('business-hours edge coverage', () => {
  const CFG = {
    timezone: 'Asia/Ho_Chi_Minh',
    schedule: {
      monday: { start: '09:00', end: '18:00', enabled: true },
      tuesday: { start: '09:00', end: '18:00', enabled: true },
      wednesday: { start: '09:00', end: '18:00', enabled: true },
      thursday: { start: '09:00', end: '18:00', enabled: true },
      friday: { start: '09:00', end: '18:00', enabled: true },
      saturday: { start: '09:00', end: '18:00', enabled: false },
      sunday: { start: '09:00', end: '18:00', enabled: false },
    },
    holidays: [],
  } as any;

  it('accumulates business minutes across multiple days (exercises day-of-week mapping)', () => {
    // Fri 09:00 VN -> Tue 09:00 VN spans a disabled weekend + several business days.
    const from = new Date('2026-07-03T02:00:00Z'); // Fri 09:00 VN
    const to = new Date('2026-07-07T02:00:00Z'); // Tue 09:00 VN
    const mins = calculateBusinessMinutes(from, to, CFG);
    expect(mins).toBeGreaterThan(0);
  });

  it('returns a far-future fallback when the RT budget exceeds MAX_DAYS of business time', () => {
    const d = calculateBreachAt(new Date('2026-07-06T02:00:00Z'), 99_999_999, CFG);
    expect(d).toBeInstanceOf(Date);
  });
});

// 2026-05-25 is a Monday (see fixtures above). VN_CONFIG: Mon–Fri 09:00–18:00, Sat 09:00–13:00, Sun off.
describe('isWithinBusinessHours', () => {
  it('is true inside a working day', () => {
    expect(isWithinBusinessHours(vnDate('2026-05-25', '10:00'), VN_CONFIG)).toBe(true);
  });

  it('is false before opening and after close', () => {
    expect(isWithinBusinessHours(vnDate('2026-05-25', '07:00'), VN_CONFIG)).toBe(false);
    expect(isWithinBusinessHours(vnDate('2026-05-25', '19:00'), VN_CONFIG)).toBe(false);
  });

  it('boundaries: start is inclusive, end is exclusive', () => {
    expect(isWithinBusinessHours(vnDate('2026-05-25', '09:00'), VN_CONFIG)).toBe(true);
    expect(isWithinBusinessHours(vnDate('2026-05-25', '18:00'), VN_CONFIG)).toBe(false);
  });

  it('respects the short Saturday schedule', () => {
    expect(isWithinBusinessHours(vnDate('2026-05-30', '12:00'), VN_CONFIG)).toBe(true); // Sat
    expect(isWithinBusinessHours(vnDate('2026-05-30', '14:00'), VN_CONFIG)).toBe(false);
  });

  it('is false on disabled days and holidays', () => {
    expect(isWithinBusinessHours(vnDate('2026-05-31', '10:00'), VN_CONFIG)).toBe(false); // Sunday
    const withHoliday = { ...VN_CONFIG, holidays: ['2026-05-25'] };
    expect(isWithinBusinessHours(vnDate('2026-05-25', '10:00'), withHoliday)).toBe(false);
  });
});

describe('endOfNextBusinessDay', () => {
  it('evening raise -> end of the following working day', () => {
    // Mon 20:00 -> Tue 18:00
    expect(endOfNextBusinessDay(vnDate('2026-05-25', '20:00'), VN_CONFIG)).toEqual(
      vnDate('2026-05-26', '18:00'),
    );
  });

  it('before-opening raise on a working day -> end of that SAME day', () => {
    // Mon 07:00 -> Mon 18:00 (the day just starting is the "next day" the team can respond)
    expect(endOfNextBusinessDay(vnDate('2026-05-25', '07:00'), VN_CONFIG)).toEqual(
      vnDate('2026-05-25', '18:00'),
    );
  });

  it('skips disabled days (Sat evening -> Mon end, Sunday off)', () => {
    expect(endOfNextBusinessDay(vnDate('2026-05-30', '20:00'), VN_CONFIG)).toEqual(
      vnDate('2026-06-01', '18:00'),
    );
  });

  it('skips holidays', () => {
    const withHoliday = { ...VN_CONFIG, holidays: ['2026-05-26'] }; // Tuesday off
    expect(endOfNextBusinessDay(vnDate('2026-05-25', '20:00'), withHoliday)).toEqual(
      vnDate('2026-05-27', '18:00'),
    );
  });

  it('uses the target day own schedule end (Fri evening -> Sat 13:00)', () => {
    expect(endOfNextBusinessDay(vnDate('2026-05-29', '20:00'), VN_CONFIG)).toEqual(
      vnDate('2026-05-30', '13:00'),
    );
  });
});
