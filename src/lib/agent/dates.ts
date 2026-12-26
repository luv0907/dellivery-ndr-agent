import type { Lang, Slot } from "./types";

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's date in India (IST), as YYYY-MM-DD. */
export function istToday(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekdayOf(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export const MAX_DAYS_AHEAD = 3;

export type DateCheck =
  | { ok: true; date: string }
  | { ok: false; reason: "SUNDAY" | "PAST" | "TOO_FAR"; suggestion: string | null };

/** Re-attempt rules from the brief: today to 3 days ahead (IST), never Sunday. */
export function checkDate(today: string, date: string): DateCheck {
  const offset = diffDays(today, date);
  if (offset < 0) return { ok: false, reason: "PAST", suggestion: firstValidFrom(today, today) };
  if (offset > MAX_DAYS_AHEAD) return { ok: false, reason: "TOO_FAR", suggestion: lastValid(today) };
  if (weekdayOf(date) === 0) return { ok: false, reason: "SUNDAY", suggestion: firstValidFrom(today, addDays(date, 1)) };
  return { ok: true, date };
}

function firstValidFrom(today: string, start: string): string | null {
  for (let i = 0; i <= MAX_DAYS_AHEAD; i++) {
    const d = addDays(start, i);
    const off = diffDays(today, d);
    if (off > MAX_DAYS_AHEAD) break;
    if (off >= 0 && weekdayOf(d) !== 0) return d;
  }
  // nothing forward in the window: take the latest valid day
  return lastValid(today);
}

function lastValid(today: string): string | null {
  for (let i = MAX_DAYS_AHEAD; i >= 0; i--) {
    const d = addDays(today, i);
    if (weekdayOf(d) !== 0) return d;
  }
  return null;
}

/** Next date (within the window) that falls on the given weekday, from tomorrow. */
export function nextWeekday(today: string, weekday: number): string {
  for (let i = 1; i <= 7; i++) {
    const d = addDays(today, i);
    if (weekdayOf(d) === weekday) return d;
  }
  return addDays(today, 7);
}

const LOCALE: Record<Lang, string> = { en: "en-IN", hinglish: "en-IN", hi: "hi-IN", ta: "ta-IN" };

export function formatDate(ymd: string, lang: Lang): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return new Intl.DateTimeFormat(LOCALE[lang], {
    weekday: "long",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
}

export const SLOT_LABEL: Record<Lang, Record<Slot, string>> = {
  en: { morning: "morning (9 AM–12 PM)", afternoon: "afternoon (12–4 PM)", evening: "evening (4–8 PM)" },
  hinglish: { morning: "subah (9–12 baje)", afternoon: "dopahar (12–4 baje)", evening: "shaam (4–8 baje)" },
  hi: { morning: "सुबह (9–12 बजे)", afternoon: "दोपहर (12–4 बजे)", evening: "शाम (4–8 बजे)" },
  ta: { morning: "காலை (9–12 மணி)", afternoon: "மதியம் (12–4 மணி)", evening: "மாலை (4–8 மணி)" },
};
