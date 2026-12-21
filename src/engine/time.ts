/**
 * Time-zone helpers built on Intl (no external tz database needed).
 * The default business time zone is Asia/Ho_Chi_Minh (UTC+7, no DST) but the helpers are generic.
 */
export const BUSINESS_TZ = 'Asia/Ho_Chi_Minh';

export interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
    fmtCache.set(tz, f);
  }
  return f;
}
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(instant: Date | string, tz: string = BUSINESS_TZ): LocalParts {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid instant: ${String(instant)}`);
  const parts = Object.fromEntries(fmt(tz).formatToParts(d).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday as string] ?? 0,
  };
}

/** Offset (minutes) of tz at the given instant. */
export function tzOffsetMinutes(instant: Date, tz: string = BUSINESS_TZ): number {
  const p = localParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** Convert a wall-clock time in tz to a UTC instant. */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string = BUSINESS_TZ): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  let offset = tzOffsetMinutes(guess, tz);
  let result = new Date(guess.getTime() - offset * 60000);
  const offset2 = tzOffsetMinutes(result, tz);
  if (offset2 !== offset) {
    offset = offset2;
    result = new Date(guess.getTime() - offset * 60000);
  }
  return result;
}

/** Local calendar date (YYYY-MM-DD) of an instant in tz. */
export function localDate(instant: Date | string, tz: string = BUSINESS_TZ): string {
  const p = localParts(instant, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function parseLocalDate(date: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`Expected YYYY-MM-DD, got "${date}"`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) throw new RangeError(`Invalid calendar date "${date}"`);
  return { year, month, day };
}

/** Add calendar days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseLocalDate(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}
