const DAY_MS = 86_400_000;
const NEAR_MS = 270 * DAY_MS;

const withoutYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
const withYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });
const exact = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' });

export function toDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromDay(day: string): Date {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export function inDays(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDay(date);
}

export function dayOf(instant: string): string {
  return toDay(new Date(instant));
}

export function dayLabel(day: string): string {
  return shortDate(fromDay(day));
}

export function weekdayLabel(day: string): string {
  return weekday.format(fromDay(day));
}

export function shortDate(date: Date): string {
  const isNear = Math.abs(date.getTime() - Date.now()) < NEAR_MS;
  return (isNear ? withoutYear : withYear).format(date);
}

export function exactDate(instant: string): string {
  return exact.format(new Date(instant));
}

export function timeAgo(instant: string): string {
  const seconds = Math.max(0, (Date.now() - Date.parse(instant)) / 1000);
  if (seconds < 60) {
    return 'just now';
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m`;
  }
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)}h`;
  }
  return seconds < 86_400 * 14 ? `${Math.floor(seconds / 86_400)}d` : shortDate(new Date(instant));
}

export type DueState = 'overdue' | 'soon' | 'later';

export function dueState(day: string): DueState {
  const days = Math.round((fromDay(day).getTime() - fromDay(toDay(new Date())).getTime()) / DAY_MS);
  if (days < 0) {
    return 'overdue';
  }
  return days <= 2 ? 'soon' : 'later';
}

export function parseDay(text: string): string | null {
  const input = text.trim().toLowerCase();
  const relative = /^(?:in )?(\d+) ?(d|days?|w|weeks?|m|months?)$/.exec(input);
  if (relative) {
    const count = Number(relative[1]);
    const unit = relative[2]?.charAt(0);
    return inDays(count * (unit === 'd' ? 1 : unit === 'w' ? 7 : 30));
  }
  if (input === 'today') {
    return inDays(0);
  }
  if (input === 'tomorrow') {
    return inDays(1);
  }
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const wanted = input.length >= 3 ? weekdays.findIndex((name) => name.startsWith(input.replace(/^next /, ''))) : -1;
  if (wanted >= 0) {
    return inDays((wanted - new Date().getDay() + 7) % 7 || 7);
  }
  if (!/\d/.test(input)) {
    return null;
  }
  const hasYear = /\d{4}/.test(input);
  const parsed = new Date(hasYear ? input : `${input} ${new Date().getFullYear()}`);
  return Number.isNaN(parsed.getTime()) ? null : toDay(parsed);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
