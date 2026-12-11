import { validDay } from "@/server/audit-view/filter";

// Report periods are whole calendar days in shop time (Asia/Tokyo), both ends included.
export const MAX_REPORT_DAYS = 366;

export type ReportRange = { from: string; to: string };

const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" });

// "2026-12-11" for the moment given, in Japan.
export const tokyoDay = (now: Date = new Date()): string => dayFormat.format(now);

const toUtcDate = (day: string) => new Date(`${day}T00:00:00Z`);
const fromUtcDate = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(day: string, amount: number): string {
  const date = toUtcDate(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return fromUtcDate(date);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / 86_400_000) + 1;
}

export const firstOfMonth = (day: string) => `${day.slice(0, 8)}01`;

function lastOfMonth(day: string): string {
  const date = toUtcDate(firstOfMonth(day));
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return fromUtcDate(date);
}

// Monday of the week the day is in.
function mondayOf(day: string): string {
  const weekday = toUtcDate(day).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

export type PresetKey = "today" | "yesterday" | "thisWeek" | "thisMonth" | "lastMonth";

export function presets(today: string): Record<PresetKey, ReportRange> {
  const lastMonthEnd = addDays(firstOfMonth(today), -1);
  return {
    today: { from: today, to: today },
    yesterday: { from: addDays(today, -1), to: addDays(today, -1) },
    thisWeek: { from: mondayOf(today), to: today },
    thisMonth: { from: firstOfMonth(today), to: today },
    lastMonth: { from: firstOfMonth(lastMonthEnd), to: lastOfMonth(lastMonthEnd) },
  };
}

// The period from the address bar, never trusted: anything missing or invalid becomes "this
// month so far", a reversed period is turned around, and a very long one is cut to the last
// 366 days of it.
export function parseRange(params: { from?: string; to?: string }, now: Date = new Date()): ReportRange & { clamped: boolean } {
  const today = tokyoDay(now);
  const from = validDay(String(params.from ?? ""));
  const to = validDay(String(params.to ?? ""));
  if (!from && !to) return { ...presets(today).thisMonth, clamped: false };

  let start = from ?? (to as string);
  let end = to ?? (from as string);
  if (start > end) [start, end] = [end, start];
  if (daysBetween(start, end) > MAX_REPORT_DAYS) {
    return { from: addDays(end, -(MAX_REPORT_DAYS - 1)), to: end, clamped: true };
  }
  return { from: start, to: end, clamped: false };
}

// Every day of the period, for a table without gaps.
export function eachDay({ from, to }: ReportRange): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
