/**
 * Business Hours SLA Calculation Utility
 *
 * Pure functions for calculating elapsed business minutes and breach timestamps,
 * respecting business hours schedules and holidays.
 */

export interface DaySchedule {
  enabled: boolean;
  start: string; // "HH:mm"
  end: string; // "HH:mm"
}

export interface BusinessHoursConfig {
  timezone: string;
  schedule: Record<string, DaySchedule>;
  holidays?: string[]; // ISO date strings "YYYY-MM-DD"
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Parse "HH:mm" to minutes since midnight
 */
function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Get date string "YYYY-MM-DD" for a Date in a given timezone
 */
function getDateStringInTz(date: Date, timezone: string): string {
  return date.toLocaleDateString('en-CA', { timeZone: timezone }); // en-CA gives YYYY-MM-DD
}

/**
 * Get minutes since midnight for a Date in a given timezone
 */
function getMinutesSinceMidnightInTz(date: Date, timezone: string): number {
  const parts = date.toLocaleTimeString('en-GB', { timeZone: timezone, hour12: false }).split(':');
  return parseInt(parts[0]) * 60 + parseInt(parts[1]);
}

/**
 * Create a Date at midnight of a specific date in a timezone, then add minutes
 */
function createDateInTz(dateStr: string, minutesSinceMidnight: number, timezone: string): Date {
  // Parse the date string
  const [year, month, day] = dateStr.split('-').map(Number);

  // Create a date at noon UTC to avoid DST edge cases, then adjust
  const hours = Math.floor(minutesSinceMidnight / 60);
  const minutes = minutesSinceMidnight % 60;

  // Build an ISO string with the target time and use the timezone offset
  const dateTimeStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;

  // Use Intl to get the UTC offset for this timezone at this date
  const tempDate = new Date(`${dateStr}T12:00:00Z`);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'shortOffset',
  });
  const parts = formatter.formatToParts(tempDate);
  const tzPart = parts.find((p) => p.type === 'timeZoneName');
  const offsetStr = tzPart?.value ?? 'GMT+0';

  // Parse offset like "GMT+7" or "GMT-5:30"
  const offsetMatch = offsetStr.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  let offsetMinutes = 0;
  if (offsetMatch) {
    const sign = offsetMatch[1] === '+' ? 1 : -1;
    offsetMinutes = sign * (parseInt(offsetMatch[2]) * 60 + parseInt(offsetMatch[3] || '0'));
  }

  // The local time we want is dateTimeStr in the target timezone
  // UTC time = local time - offset
  const localMs = new Date(dateTimeStr + 'Z').getTime();
  return new Date(localMs - offsetMinutes * 60000);
}

/**
 * Get the next calendar date string after a given date string
 */
function nextDateStr(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

/**
 * Check if a date string is a holiday
 */
function isHoliday(dateStr: string, holidays: string[]): boolean {
  return holidays.includes(dateStr);
}

/**
 * Get business minutes for a specific day, between two time bounds (in minutes since midnight)
 */
function getBusinessMinutesForDay(
  schedule: DaySchedule,
  fromMinute: number,
  toMinute: number,
): number {
  if (!schedule.enabled) return 0;

  const schedStart = parseTimeToMinutes(schedule.start);
  const schedEnd = parseTimeToMinutes(schedule.end);

  const overlapStart = Math.max(fromMinute, schedStart);
  const overlapEnd = Math.min(toMinute, schedEnd);

  return Math.max(0, overlapEnd - overlapStart);
}

/**
 * Calculate total business minutes elapsed between two timestamps.
 *
 * Only counts time that falls within business hours schedule,
 * excluding holidays and disabled days.
 */
export function calculateBusinessMinutes(
  startTime: Date,
  endTime: Date,
  config: BusinessHoursConfig,
): number {
  if (endTime <= startTime) return 0;

  const { timezone, schedule, holidays = [] } = config;

  let totalMinutes = 0;
  let currentDateStr = getDateStringInTz(startTime, timezone);
  const endDateStr = getDateStringInTz(endTime, timezone);

  // Iterate day by day
  let safetyCounter = 0;
  const MAX_DAYS = 365; // prevent infinite loop

  while (currentDateStr <= endDateStr && safetyCounter < MAX_DAYS) {
    safetyCounter++;

    // Skip holidays
    if (isHoliday(currentDateStr, holidays)) {
      currentDateStr = nextDateStr(currentDateStr);
      continue;
    }

    // Get day-of-week for this date
    const tempDate = new Date(currentDateStr + 'T12:00:00Z');
    const dow = tempDate.getUTCDay();
    const dayName = DAY_NAMES[dow];
    const daySchedule = schedule[dayName];

    if (!daySchedule || !daySchedule.enabled) {
      currentDateStr = nextDateStr(currentDateStr);
      continue;
    }

    // Determine time bounds for this day
    let fromMinute = 0;
    let toMinute = 24 * 60;

    if (currentDateStr === getDateStringInTz(startTime, timezone)) {
      fromMinute = getMinutesSinceMidnightInTz(startTime, timezone);
    }
    if (currentDateStr === endDateStr) {
      toMinute = getMinutesSinceMidnightInTz(endTime, timezone);
    }

    totalMinutes += getBusinessMinutesForDay(daySchedule, fromMinute, toMinute);
    currentDateStr = nextDateStr(currentDateStr);
  }

  return totalMinutes;
}

/**
 * Calculate the exact timestamp when SLA will breach,
 * given a start time and target business minutes.
 *
 * Walks forward through business hours until targetMinutes are consumed.
 */
export function calculateBreachAt(
  startTime: Date,
  targetMinutes: number,
  config: BusinessHoursConfig,
): Date {
  if (targetMinutes <= 0) return startTime;

  const { timezone, schedule, holidays = [] } = config;

  let remainingMinutes = targetMinutes;
  let currentDateStr = getDateStringInTz(startTime, timezone);

  let safetyCounter = 0;
  const MAX_DAYS = 365;

  while (remainingMinutes > 0 && safetyCounter < MAX_DAYS) {
    safetyCounter++;

    // Skip holidays
    if (isHoliday(currentDateStr, holidays)) {
      currentDateStr = nextDateStr(currentDateStr);
      continue;
    }

    const tempDate = new Date(currentDateStr + 'T12:00:00Z');
    const dow = tempDate.getUTCDay();
    const dayName = DAY_NAMES[dow];
    const daySchedule = schedule[dayName];

    if (!daySchedule || !daySchedule.enabled) {
      currentDateStr = nextDateStr(currentDateStr);
      continue;
    }

    const schedStart = parseTimeToMinutes(daySchedule.start);
    const schedEnd = parseTimeToMinutes(daySchedule.end);

    // On the start day, skip to the actual start minute
    let fromMinute = schedStart;
    if (currentDateStr === getDateStringInTz(startTime, timezone)) {
      const startMinute = getMinutesSinceMidnightInTz(startTime, timezone);
      fromMinute = Math.max(startMinute, schedStart);

      // If start is after business hours end, skip to next day
      if (fromMinute >= schedEnd) {
        currentDateStr = nextDateStr(currentDateStr);
        continue;
      }
    }

    const availableMinutes = schedEnd - fromMinute;

    if (remainingMinutes <= availableMinutes) {
      // Breach happens on this day
      const breachMinute = fromMinute + remainingMinutes;
      return createDateInTz(currentDateStr, breachMinute, timezone);
    }

    // Consume all available minutes and move to next day
    remainingMinutes -= availableMinutes;
    currentDateStr = nextDateStr(currentDateStr);
  }

  // Fallback: if we somehow exhaust MAX_DAYS, return a far-future date
  return new Date(startTime.getTime() + targetMinutes * 60000);
}

/**
 * Is the given instant inside business hours (enabled day, not a holiday,
 * within [start, end) of that day's schedule)? Used to classify a ticket's
 * raise time as in-hours vs after-hours (target-set selection).
 */
export function isWithinBusinessHours(date: Date, config: BusinessHoursConfig): boolean {
  const { timezone, schedule, holidays = [] } = config;
  const dateStr = getDateStringInTz(date, timezone);
  if (isHoliday(dateStr, holidays)) return false;

  const dow = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  const daySchedule = schedule[DAY_NAMES[dow]];
  if (!daySchedule || !daySchedule.enabled) return false;

  const minute = getMinutesSinceMidnightInTz(date, timezone);
  return minute >= parseTimeToMinutes(daySchedule.start) && minute < parseTimeToMinutes(daySchedule.end);
}

/**
 * End (schedule `end`, e.g. 18:00) of the "next business day" relative to an
 * after-hours instant — the contract's "Trong ngày tiếp theo" FRT deadline.
 *
 * Raised before that day's opening on a working day (e.g. Wed 07:00) → end of that SAME
 * day (Wed 18:00): the day just starting IS the next day the team can respond.
 * Otherwise (evening / holiday / disabled day) → end of the first enabled,
 * non-holiday day strictly after the raise date (Sat 20:00 → Mon 18:00 when Sunday is off).
 */
export function endOfNextBusinessDay(date: Date, config: BusinessHoursConfig): Date {
  const { timezone, schedule, holidays = [] } = config;

  const raiseDateStr = getDateStringInTz(date, timezone);
  const raiseDow = new Date(raiseDateStr + 'T12:00:00Z').getUTCDay();
  const raiseDaySchedule = schedule[DAY_NAMES[raiseDow]];
  if (
    raiseDaySchedule?.enabled &&
    !isHoliday(raiseDateStr, holidays) &&
    getMinutesSinceMidnightInTz(date, timezone) < parseTimeToMinutes(raiseDaySchedule.start)
  ) {
    return createDateInTz(raiseDateStr, parseTimeToMinutes(raiseDaySchedule.end), timezone);
  }

  let currentDateStr = nextDateStr(raiseDateStr);
  let safetyCounter = 0;
  const MAX_DAYS = 365;
  while (safetyCounter < MAX_DAYS) {
    safetyCounter++;
    const dow = new Date(currentDateStr + 'T12:00:00Z').getUTCDay();
    const daySchedule = schedule[DAY_NAMES[dow]];
    if (daySchedule?.enabled && !isHoliday(currentDateStr, holidays)) {
      return createDateInTz(currentDateStr, parseTimeToMinutes(daySchedule.end), timezone);
    }
    currentDateStr = nextDateStr(currentDateStr);
  }

  // Fallback mirroring calculateBreachAt: schedule with no enabled day at all.
  return new Date(date.getTime() + 24 * 60 * 60000);
}

/**
 * Get the default business hours config (Vietnam standard)
 */
export function getDefaultBusinessHoursConfig(): BusinessHoursConfig {
  // Per SLA STM-STD: business hours are 08:30–18:00, Monday through Saturday (T2→T7).
  return {
    timezone: 'Asia/Ho_Chi_Minh',
    schedule: {
      monday: { start: '08:30', end: '18:00', enabled: true },
      tuesday: { start: '08:30', end: '18:00', enabled: true },
      wednesday: { start: '08:30', end: '18:00', enabled: true },
      thursday: { start: '08:30', end: '18:00', enabled: true },
      friday: { start: '08:30', end: '18:00', enabled: true },
      saturday: { start: '08:30', end: '18:00', enabled: true },
      sunday: { start: '08:30', end: '18:00', enabled: false },
    },
    holidays: [],
  };
}

/**
 * Validate and normalize a BusinessHoursConfig from JSON (e.g. from SlaPolicy.businessHours)
 * Returns null if the config is empty/invalid, meaning "use 24/7 calculation"
 */
export function parseBusinessHoursConfig(raw: any): BusinessHoursConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.timezone || !raw.schedule) return null;

  // Check at least one day is enabled
  const hasEnabledDay = Object.values(raw.schedule).some(
    (day: any) => day && day.enabled && day.start && day.end,
  );
  if (!hasEnabledDay) return null;

  return {
    timezone: raw.timezone,
    schedule: raw.schedule,
    holidays: Array.isArray(raw.holidays) ? raw.holidays : [],
  };
}
