import { ConvexError } from 'convex/values';

const TIME_ZONE = 'Europe/Amsterdam';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** "Fri 18 Dec, 18:00" in Amsterdam time. */
export function formatDateTime(epoch: number): string {
  return dateTime.format(epoch);
}

export type DueState = 'overdue' | 'soon' | 'ok';

export function dueState(dueAt: number, now: number): DueState {
  if (dueAt < now) return 'overdue';
  return dueAt - now <= DAY ? 'soon' : 'ok';
}

/** "2 days overdue", "due in 5 hours", "due in 3 days". */
export function dueLabel(dueAt: number, now: number): string {
  const diff = Math.abs(dueAt - now);
  const amount =
    diff < HOUR
      ? 'under an hour'
      : diff < DAY
        ? plural(Math.round(diff / HOUR), 'hour')
        : plural(Math.round(diff / DAY), 'day');
  return dueAt < now ? `${amount} overdue` : `due in ${amount}`;
}

export function timeAgo(at: number, now: number): string {
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return 'just now';
  if (diff < HOUR) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < DAY) return `${plural(Math.round(diff / HOUR), 'hour')} ago`;
  return `${plural(Math.round(diff / DAY), 'day')} ago`;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}

/** Value for <input type="datetime-local"> in the browser's own time zone. */
export function toLocalInput(epoch: number): string {
  const d = new Date(epoch);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): number | null {
  const epoch = new Date(value).getTime();
  return Number.isFinite(epoch) ? epoch : null;
}

/** The message to show a person when a Convex call fails. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === 'string') return error.data;
  return 'Something went wrong. Please try again.';
}
