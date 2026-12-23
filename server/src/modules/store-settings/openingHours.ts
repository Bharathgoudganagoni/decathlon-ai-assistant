export type WeekdayKey =
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday';

export interface OpeningPeriod {
  open: string; // "HH:MM" 24-hour
  close: string; // "HH:MM" 24-hour
}

export interface DayOpeningHours {
  isClosed: boolean;
  periods: OpeningPeriod[];
}

export type WeeklyOpeningHours = Record<WeekdayKey, DayOpeningHours>;

export interface StoreHoursExceptionRecord {
  exceptionDate: Date;
  isClosed: boolean;
  openingHours: unknown;
  reason?: string | null;
}

export interface StoreOpenStatus {
  isOpen: boolean;
  timezone: string;
  currentLocalDate: string; // YYYY-MM-DD
  currentLocalTime: string; // HH:MM
  reason?: string | null;
  nextOpeningAt: string | null; // e.g. "2026-12-16 10:00 (Asia/Kolkata)"
  nextOpeningLabel: string | null; // e.g. "Tomorrow at 10:00 AM" or "Today at 2:00 PM"
}

export const DEFAULT_WEEKLY_OPENING_HOURS: WeeklyOpeningHours = {
  monday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  tuesday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  wednesday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  thursday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  friday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  saturday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] },
  sunday: { isClosed: false, periods: [{ open: '10:00', close: '21:00' }] }
};

const WEEKDAYS: WeekdayKey[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function format12Hour(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

function getLocalParts(date: Date, timezone: string) {
  const tz = isValidIanaTimezone(timezone) ? timezone : 'UTC';
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const weekday = (map.weekday || 'monday').toLowerCase() as WeekdayKey;
  const timeStr = `${hour}:${map.minute}`;
  return { tz, dateStr, weekday, timeStr, minutes: parseMinutes(timeStr) };
}

export function normalizeDaySchedule(raw: unknown): DayOpeningHours {
  if (!raw || typeof raw !== 'object') {
    return { isClosed: true, periods: [] };
  }

  // Handle array shorthand: [{ open, close }]
  if (Array.isArray(raw)) {
    const periods: OpeningPeriod[] = raw
      .filter(
        (p): p is OpeningPeriod =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as OpeningPeriod).open === 'string' &&
          typeof (p as OpeningPeriod).close === 'string'
      )
      .map((p) => ({ open: p.open, close: p.close }))
      .sort((a, b) => parseMinutes(a.open) - parseMinutes(b.open));
    return periods.length > 0 ? { isClosed: false, periods } : { isClosed: true, periods: [] };
  }

  const obj = raw as Record<string, unknown>;
  const isClosed = Boolean(obj.isClosed);

  // Handle single-period shorthand: { open: "09:00", close: "21:00" }
  let rawPeriods: unknown[] = [];
  if (Array.isArray(obj.periods)) {
    rawPeriods = obj.periods;
  } else if (typeof obj.open === 'string' && typeof obj.close === 'string') {
    rawPeriods = [{ open: obj.open, close: obj.close }];
  }

  const periods: OpeningPeriod[] = rawPeriods
    .filter(
      (p): p is OpeningPeriod =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as OpeningPeriod).open === 'string' &&
        typeof (p as OpeningPeriod).close === 'string'
    )
    .map((p) => ({ open: p.open, close: p.close }))
    .sort((a, b) => parseMinutes(a.open) - parseMinutes(b.open));

  if (isClosed || periods.length === 0) {
    return { isClosed: true, periods: [] };
  }
  return { isClosed: false, periods };
}

export function normalizeWeeklyOpeningHours(raw: unknown): WeeklyOpeningHours {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    monday: normalizeDaySchedule(source.monday ?? DEFAULT_WEEKLY_OPENING_HOURS.monday),
    tuesday: normalizeDaySchedule(source.tuesday ?? DEFAULT_WEEKLY_OPENING_HOURS.tuesday),
    wednesday: normalizeDaySchedule(source.wednesday ?? DEFAULT_WEEKLY_OPENING_HOURS.wednesday),
    thursday: normalizeDaySchedule(source.thursday ?? DEFAULT_WEEKLY_OPENING_HOURS.thursday),
    friday: normalizeDaySchedule(source.friday ?? DEFAULT_WEEKLY_OPENING_HOURS.friday),
    saturday: normalizeDaySchedule(source.saturday ?? DEFAULT_WEEKLY_OPENING_HOURS.saturday),
    sunday: normalizeDaySchedule(source.sunday ?? DEFAULT_WEEKLY_OPENING_HOURS.sunday)
  };
}

function getScheduleForDate(
  dateStr: string,
  weekday: WeekdayKey,
  weeklyHours: Record<string, unknown>,
  exceptionMap: Map<string, StoreHoursExceptionRecord>
): { schedule: DayOpeningHours; reason: string | null } {
  const exception = exceptionMap.get(dateStr);
  if (exception) {
    if (exception.isClosed) {
      return { schedule: { isClosed: true, periods: [] }, reason: exception.reason ?? 'Holiday / special closure' };
    }
    const override = normalizeDaySchedule(exception.openingHours);
    if (!override.isClosed) {
      return { schedule: override, reason: exception.reason ?? null };
    }
  }
  return {
    schedule: normalizeDaySchedule(weeklyHours[weekday]),
    reason: null
  };
}

function addDaysToDateStr(dateStr: string, days: number): { dateStr: string; weekday: WeekdayKey } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const nextDateStr = utcDate.toISOString().slice(0, 10);
  const weekday = WEEKDAYS[utcDate.getUTCDay()];
  return { dateStr: nextDateStr, weekday };
}

export function getStoreOpenStatus(
  store: { timezone: string; openingHours: unknown },
  exceptions: StoreHoursExceptionRecord[],
  now: Date = new Date()
): StoreOpenStatus {
  const local = getLocalParts(now, store.timezone);
  const weeklyHours =
    store.openingHours && typeof store.openingHours === 'object'
      ? (store.openingHours as Record<string, unknown>)
      : (DEFAULT_WEEKLY_OPENING_HOURS as unknown as Record<string, unknown>);

  const exceptionMap = new Map<string, StoreHoursExceptionRecord>();
  for (const ex of exceptions) {
    const d = ex.exceptionDate instanceof Date ? ex.exceptionDate.toISOString().slice(0, 10) : String(ex.exceptionDate).slice(0, 10);
    exceptionMap.set(d, ex);
  }

  const today = getScheduleForDate(local.dateStr, local.weekday, weeklyHours, exceptionMap);

  if (!today.schedule.isClosed) {
    for (const period of today.schedule.periods) {
      const openMin = parseMinutes(period.open);
      const closeMin = parseMinutes(period.close);
      if (local.minutes >= openMin && local.minutes < closeMin) {
        return {
          isOpen: true,
          timezone: local.tz,
          currentLocalDate: local.dateStr,
          currentLocalTime: local.timeStr,
          reason: today.reason,
          nextOpeningAt: null,
          nextOpeningLabel: null
        };
      }
    }
  }

  // Store is currently closed; check remaining periods today, then up to 14 days ahead
  if (!today.schedule.isClosed) {
    const laterToday = today.schedule.periods.find((p) => parseMinutes(p.open) > local.minutes);
    if (laterToday) {
      return {
        isOpen: false,
        timezone: local.tz,
        currentLocalDate: local.dateStr,
        currentLocalTime: local.timeStr,
        reason: today.reason,
        nextOpeningAt: `${local.dateStr} ${laterToday.open} (${local.tz})`,
        nextOpeningLabel: `Today at ${format12Hour(laterToday.open)}`
      };
    }
  }

  for (let offset = 1; offset <= 14; offset++) {
    const nextDay = addDaysToDateStr(local.dateStr, offset);
    const nextSched = getScheduleForDate(nextDay.dateStr, nextDay.weekday, weeklyHours, exceptionMap);
    if (!nextSched.schedule.isClosed && nextSched.schedule.periods.length > 0) {
      const first = nextSched.schedule.periods[0];
      const dayLabel =
        offset === 1
          ? 'Tomorrow'
          : `${nextDay.weekday.charAt(0).toUpperCase() + nextDay.weekday.slice(1)} (${nextDay.dateStr})`;
      return {
        isOpen: false,
        timezone: local.tz,
        currentLocalDate: local.dateStr,
        currentLocalTime: local.timeStr,
        reason: today.reason,
        nextOpeningAt: `${nextDay.dateStr} ${first.open} (${local.tz})`,
        nextOpeningLabel: `${dayLabel} at ${format12Hour(first.open)}`
      };
    }
  }

  return {
    isOpen: false,
    timezone: local.tz,
    currentLocalDate: local.dateStr,
    currentLocalTime: local.timeStr,
    reason: today.reason,
    nextOpeningAt: null,
    nextOpeningLabel: null
  };
}

const ORDERED_DISPLAY_WEEKDAYS: WeekdayKey[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday'
];

/**
 * Formats normalized weekly store hours (Mon-Sun) into readable 12-hour text for AI grounding.
 */
export function formatWeeklyOpeningHoursSummary(openingHours: unknown): string {
  const normalized = normalizeWeeklyOpeningHours(openingHours);
  return ORDERED_DISPLAY_WEEKDAYS.map((day) => {
    const label = day.charAt(0).toUpperCase() + day.slice(1);
    const sched = normalized[day];
    if (sched.isClosed || sched.periods.length === 0) {
      return `${label}: Closed`;
    }
    const ranges = sched.periods
      .map((p) => `${format12Hour(p.open)} - ${format12Hour(p.close)}`)
      .join(', ');
    return `${label}: ${ranges}`;
  }).join('; ');
}

/**
 * Formats store address and city cleanly without duplicating the city when already present in the address.
 */
export function formatStoreLocation(address?: string | null, city?: string | null): string {
  const addr = address?.trim() || '';
  const cityName = city?.trim() || '';
  if (!addr) return cityName;
  if (!cityName || addr.toLowerCase().includes(cityName.toLowerCase())) {
    return addr;
  }
  return `${addr}, ${cityName}`;
}
