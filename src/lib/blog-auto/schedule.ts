// Scheduling in the owner's time zone. Cloudflare Cron Triggers run on UTC only, so the cron Worker ticks every 30
// minutes and this module decides whether a configured local slot is due. Pure functions; no I/O.
import type { Settings } from "./settings";

/** A slot missed by more than this (e.g. the Worker was paused) is not run late. */
export const LATE_WINDOW_MINUTES = 6 * 60;

type Local = { date: string; weekday: number; minutes: number };
const WEEKDAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Wall-clock date, ISO weekday and minutes since midnight of `at` in `tz`. */
export function localParts(at: Date, tz: string): Local {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p["year"]}-${p["month"]}-${p["day"]}`,
    weekday: WEEKDAY[p["weekday"] as string] ?? 0,
    minutes: Number(p["hour"]) * 60 + Number(p["minute"]),
  };
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The UTC instant of a local wall-clock time (two passes, so DST transitions resolve correctly). */
export function zonedToUtc(date: string, hhmm: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)));
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const l = localParts(new Date(guess), tz);
    const [ly, lm, ld] = l.date.split("-").map(Number) as [number, number, number];
    const seen = Date.UTC(ly, lm - 1, ld) + l.minutes * 60_000;
    guess += wall - seen;
  }
  return new Date(guess);
}

export const slotKey = (date: string, time: string, tz: string) => `${date}T${time}@${tz}`;

/** The slot that is due now (its local time has passed today, within the late window), else null. Latest first. */
export function dueSlot(now: Date, s: Settings): { key: string; date: string } | null {
  const l = localParts(now, s.timezone);
  if (!s.days.includes(l.weekday)) return null;
  const due = s.times
    .map(toMinutes)
    .filter((t) => t <= l.minutes && l.minutes - t <= LATE_WINDOW_MINUTES)
    .sort((a, b) => b - a)[0];
  if (due === undefined) return null;
  const hhmm = `${String(Math.floor(due / 60)).padStart(2, "0")}:${String(due % 60).padStart(2, "0")}`;
  return { key: slotKey(l.date, hhmm, s.timezone), date: l.date };
}

/** The next configured slot strictly after `now` (UTC instant), searching 8 days ahead. */
export function nextRun(now: Date, s: Settings): Date | null {
  for (let day = 0; day <= 8; day++) {
    const l = localParts(new Date(now.getTime() + day * 86_400_000), s.timezone);
    if (!s.days.includes(l.weekday)) continue;
    for (const t of [...s.times].sort()) {
      const at = zonedToUtc(l.date, t, s.timezone);
      if (at > now) return at;
    }
  }
  return null;
}

/** Calendar date in Pacific time: Gemini free-tier daily quotas reset at midnight Pacific. */
export const pacificDate = (at: Date) => localParts(at, "America/Los_Angeles").date;
