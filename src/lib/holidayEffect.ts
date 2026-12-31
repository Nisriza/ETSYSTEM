/**
 * Public holidays for the predictions: today's dates from Google Calendar, and
 * how much busier trains are around them (learned by ml/START_TRAINING.py).
 */
import effect from '../data/holidayEffect.json';
import { getDB } from '../db/sqlite.ts';

export interface PublicHoliday {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  /** Google marks dates that depend on the moon as "may change". */
  tentative?: boolean;
}

/** Shown with a prediction when a holiday is close. */
export interface HolidayAlert extends PublicHoliday {
  when: 'on' | 'before' | 'after';
  /** How many percent more (or fewer, below 0) people than usual. */
  percent: number;
}

const CALENDAR_ID = process.env.GOOGLE_HOLIDAY_CALENDAR_ID || 'en.malaysia#holiday@group.v.calendar.google.com';
const KEEP_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The alert appears this many days before and after. */
const ALERT_DAYS = 2;
const ALERT_FESTIVAL_DAYS = 4;

const FESTIVALS = new RegExp(effect.festivals);
const ETS_STATES = new RegExp(effect.etsStates);

/** The same rules as read_google() in ml/START_TRAINING.py. */
export function readCalendar(text: string): PublicHoliday[] {
  return text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).flatMap((event) => {
    const field = (name: string) =>
      (event.match(new RegExp(`^${name}[^:\\r\\n]*:(.*)$`, 'm'))?.[1] ?? '').trim().replace(/\\([,;\\])/g, '$1');
    const about = field('DESCRIPTION');
    if (!about.startsWith('Public holiday') || (about.includes(' in ') && !ETS_STATES.test(about))) return [];
    const summary = field('SUMMARY');
    return [{
      date: field('DTSTART').replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3'),
      name: summary.replace(/\s*\((?:regional holiday|tentative)\)/g, ''),
      tentative: summary.includes('(tentative)'),
    }];
  });
}

let google: { until: number; list: Promise<PublicHoliday[]> } | null = null;

function googleHolidays(): Promise<PublicHoliday[]> {
  if (google && Date.now() < google.until) return google.list;
  const last = google?.list;
  const entry = { until: Date.now() + KEEP_MS, list: null as unknown as Promise<PublicHoliday[]> };
  entry.list = (async () => {
    try {
      const response = await fetch(
        `https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`,
        { signal: AbortSignal.timeout(6_000) }
      );
      if (!response.ok) throw new Error(`Google Calendar responded ${response.status}`);
      const list = readCalendar(await response.text());
      if (!list.length) throw new Error('Google Calendar is empty');
      return list;
    } catch (error) {
      console.warn('Holiday dates not refreshed, using the last ones:', (error as any)?.message);
      entry.until = Date.now() + RETRY_MS;
      return last ?? effect.savedHolidays;
    }
  })();
  google = entry;
  return entry.list;
}

/** Holidays typed in by an admin count too. */
async function adminHolidays(): Promise<PublicHoliday[]> {
  try {
    const db = await getDB();
    const rows: any[] = await db.all("SELECT name, date FROM Holidays WHERE source = 'manual'");
    return rows.flatMap((row) => {
      const date = toIso(String(row.date));
      return date ? [{ date, name: String(row.name) }] : [];
    });
  } catch {
    return [];
  }
}

/** 2027-03-10, 10/03/2027 or 10/3/2027 -> 2027-03-10 */
export function toIso(date: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const [, day, month, year] = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) ?? [];
  return year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : null;
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);

/** Days until the next holiday and since the last one, at most `most`. */
function distance(day: number, holidays: PublicHoliday[], most: number): [number, number] {
  let until = most;
  let since = most;
  for (const holiday of holidays) {
    const away = dayNumber(holiday.date) - day;
    if (away >= 0) until = Math.min(until, away);
    if (away <= 0) since = Math.min(since, -away);
  }
  return [until, since];
}

/** 1.2 = 20% more people than usual. */
export function effectOn(iso: string, holidays: PublicHoliday[]): number {
  const day = dayNumber(iso);
  const [until, since] = distance(day, holidays, effect.nearHoliday);
  const [festivalUntil, festivalSince] = distance(day, holidays.filter((h) => FESTIVALS.test(h.name)), effect.nearFestival);
  const values: Record<string, number> = {
    day_of_week: (new Date(day * DAY_MS).getUTCDay() + 6) % 7, // 0 = Monday
    is_holiday: until === 0 ? 1 : 0,
    days_to_holiday: until,
    days_since_holiday: since,
    days_to_festival: festivalUntil,
    days_since_festival: festivalSince,
  };
  const row = effect.columns.map((name) => values[name]);
  const total = effect.trees.reduce((sum, tree) => {
    let node = 0;
    while (tree.feature[node] >= 0) {
      node = row[tree.feature[node]] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
    }
    return sum + tree.value[node];
  }, 0);
  return total / effect.trees.length;
}

export function alertOn(iso: string, holidays: PublicHoliday[], factor: number): HolidayAlert | null {
  const day = dayNumber(iso);
  const away = (h: PublicHoliday) => dayNumber(h.date) - day;
  const near = holidays
    .filter((h) => Math.abs(away(h)) <= (FESTIVALS.test(h.name) ? ALERT_FESTIVAL_DAYS : ALERT_DAYS))
    .sort((a, b) => Math.abs(away(a)) - Math.abs(away(b)));
  if (!near.length) return null;
  const same = near.filter((h) => h.date === near[0].date);
  return {
    date: near[0].date,
    name: [...new Set(same.map((h) => h.name))].join(' / '),
    tentative: same.some((h) => h.tentative),
    when: away(near[0]) === 0 ? 'on' : away(near[0]) > 0 ? 'before' : 'after',
    percent: Math.round((factor - 1) * 100),
  };
}

/** For one travel date, with the newest holiday dates. */
export async function holidayEffect(date: string): Promise<{ factor: number; alert: HolidayAlert | null }> {
  const iso = toIso(date);
  if (!iso) return { factor: 1, alert: null };
  const holidays = (await Promise.all([googleHolidays(), adminHolidays()])).flat();
  const factor = effectOn(iso, holidays);
  return { factor, alert: alertOn(iso, holidays, factor) };
}
