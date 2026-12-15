// Dates for people in the lab: everything is said and shown in Europe/Amsterdam.

export const TIME_ZONE = 'Europe/Amsterdam';
const DAY = 24 * 60 * 60 * 1000;
/** Loan length when a check-out names no due date. */
export const DEFAULT_LOAN_MS = 7 * DAY;
export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** "Until Friday" with no time means the end of the working day. */
const DEFAULT_DUE_HOUR = 18;

type Parts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

export function amsterdamParts(epoch: number): Parts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'long',
  }).formatToParts(epoch);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: WEEKDAYS.indexOf(get('weekday').toLowerCase()),
  };
}

/** Epoch milliseconds for a wall-clock time in Amsterdam. */
export function amsterdamEpoch(year: number, month: number, day: number, hour = DEFAULT_DUE_HOUR, minute = 0): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const shown = amsterdamParts(guess);
  const offset = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute) - guess;
  return guess - offset;
}

/** "Tuesday 2026-12-15 14:05" for prompts and the getCurrentTime tool. */
export function describeNow(epoch: number): { date: string; weekday: string; time: string } {
  const p = amsterdamParts(epoch);
  const pad = (n: number) => String(n).padStart(2, '0');
  const weekday = WEEKDAYS[p.weekday];
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    weekday: weekday[0].toUpperCase() + weekday.slice(1),
    time: `${pad(p.hour)}:${pad(p.minute)}`,
  };
}

/** Amsterdam calendar date `days` after the date of `epoch`, at the default due hour. */
export function daysFromNow(epoch: number, days: number, hour = DEFAULT_DUE_HOUR): number {
  const p = amsterdamParts(epoch);
  const shifted = new Date(Date.UTC(p.year, p.month - 1, p.day) + days * DAY);
  return amsterdamEpoch(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate(), hour);
}

/**
 * Due date from the agent: "2026-12-18" (18:00 Amsterdam), "2026-12-18T09:30"
 * (Amsterdam wall clock) or a full ISO string with an offset. Null if it cannot
 * be read or is not in the future.
 */
export function parseDue(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const text = iso.trim();
  let epoch: number;
  const local = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(text);
  if (local) {
    const [, y, m, d, hh, mm] = local;
    epoch = amsterdamEpoch(Number(y), Number(m), Number(d), hh ? Number(hh) : DEFAULT_DUE_HOUR, mm ? Number(mm) : 0);
  } else {
    epoch = Date.parse(text);
  }
  return Number.isFinite(epoch) && epoch > now ? epoch : null;
}

export function formatDue(epoch: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(epoch);
}
