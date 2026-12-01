/**
 * Date and time utilities anchored to Asia/Kolkata (IST) with DD-MM-YYYY and 12-hour AM/PM formatting.
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Returns current date in YYYY-MM-DD format for the specified timezone (default Asia/Kolkata).
 */
export function getCurrentDateISO(timeZone = DEFAULT_TIMEZONE, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Returns current time in 12-hour HH:MM AM/PM format (e.g. "01:37 PM") for the given timezone.
 */
export function getCurrentTime12h(timeZone = DEFAULT_TIMEZONE, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(now);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '12';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const dayPeriod = (parts.find((p) => p.type === 'dayPeriod')?.value ?? 'AM').toUpperCase();
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')} ${dayPeriod}`;
}

/**
 * Converts YYYY-MM-DD to DD-MM-YYYY.
 */
export function formatDateDDMMYYYY(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/**
 * Derives the weekday name (e.g. "Tuesday") deterministically from YYYY-MM-DD using UTC calendar math
 * so local device timezone never shifts the day.
 */
export function getDayOfWeekFromISO(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return '';
  }
  return WEEKDAYS[utcDate.getUTCDay()];
}

/**
 * Converts 24-hour "HH:MM" (HTML <input type="time">) to 12-hour "hh:mm AM/PM".
 */
export function time24To12(time24: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time24.trim());
  if (!match) return time24;
  const h24 = Number(match[1]);
  const m = match[2];
  if (h24 < 0 || h24 > 23) return time24;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${period}`;
}

/**
 * Converts 12-hour "hh:mm AM/PM" to 24-hour "HH:MM" for HTML <input type="time">.
 */
export function time12To24(time12: string): string {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time12.trim());
  if (!match) return '12:00';
  let h = Number(match[1]);
  const m = match[2];
  const period = match[3].toUpperCase();
  if (period === 'AM') {
    if (h === 12) h = 0;
  } else {
    if (h !== 12) h += 12;
  }
  return `${String(h).padStart(2, '0')}:${m}`;
}
