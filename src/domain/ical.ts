// iCalendar (RFC 5545) generator for one person's shifts. Pure: data in, text out.
// The same function will back the tokenised subscription URL once there is a server.
import type { Holiday, ISODate, ShiftType } from './types';
import { addDays, isWeekend } from './dates';
import { isHoliday } from './holidays';
import { shiftTypeMap } from './shiftTypes';

export const ICAL_TZID = 'Europe/Ljubljana';

/** One scheduled day of a person, already resolved to the version it comes from. */
export interface ICalEntry {
  date: ISODate;
  code: string;
  /** ScheduleVersion.number of the version the entry comes from -> SEQUENCE. */
  versionNumber: number;
  /** Unit label for the description, e.g. "EzB". */
  unitLabel?: string;
  /** Work post (pripravniki). */
  post?: string;
}

export interface ICalInput {
  personId: string;
  personName: string;
  entries: ICalEntry[];
  shiftTypes: ShiftType[];
  holidays: Holiday[];
  /** Timestamp of generation (DTSTAMP). Passed in so the function stays pure. */
  now: Date;
  calendarName?: string;
  /** Right-hand side of the UID. Must never change once people subscribe. */
  uidDomain?: string;
}

export interface ICalEvent {
  uid: string;
  date: ISODate;
  code: string;
  summary: string;
  description: string;
  allDay: boolean;
  /** Local wall time in Europe/Ljubljana, 'YYYY-MM-DDTHH:MM'. Timed events only. */
  start?: string;
  end?: string;
  /** Real length in hours (differs from the wall-clock difference on DST change nights). */
  durationHours?: number;
  /** All-day events: last day is exclusive, as in iCalendar. */
  endDateExclusive?: ISODate;
  sequence: number;
  kind: ShiftType['kind'] | 'unknown';
}

/** Weekend and holiday days use the weekend times when the shift type has them. */
export function shiftTimes(
  type: Pick<ShiftType, 'start' | 'end' | 'weekendStart' | 'weekendEnd'>,
  date: ISODate,
  holidays: Holiday[],
): { start: string; end: string } | null {
  const special = isWeekend(date) || isHoliday(date, holidays);
  const start = special ? type.weekendStart ?? type.start : type.start;
  const end = special ? type.weekendEnd ?? type.end : type.end;
  return start && end ? { start, end } : null;
}

/** Last Sunday of a month (UTC date number). */
function lastSunday(year: number, month: number): number {
  const last = new Date(Date.UTC(year, month, 0));
  return last.getUTCDate() - last.getUTCDay();
}

/**
 * UTC offset in hours of Europe/Ljubljana for a local wall time (EU rule since 1996:
 * summer time from the last Sunday of March 02:00 to the last Sunday of October 03:00 local).
 */
export function ljubljanaOffsetHours(date: ISODate, time: string): 1 | 2 {
  const [y, m, d] = date.split('-').map(Number);
  const hm = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  if (m < 3 || m > 10) return 1;
  if (m > 3 && m < 10) return 2;
  const sunday = lastSunday(y, m);
  if (m === 3) return d > sunday || (d === sunday && hm >= 120) ? 2 : 1;
  return d < sunday || (d === sunday && hm < 180) ? 2 : 1;
}

function utcMillis(date: ISODate, time: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const h = Number(time.slice(0, 2)), min = Number(time.slice(3, 5));
  return Date.UTC(y, m - 1, d, h - ljubljanaOffsetHours(date, time), min);
}

/** Resolve entries to calendar events (used for the on-page list and for the .ics text). */
export function buildICalEvents(input: ICalInput): ICalEvent[] {
  const map = shiftTypeMap(input.shiftTypes);
  const domain = input.uidDomain ?? 'urnik-uc.invalid';
  const seen = new Map<string, number>();
  const sorted = [...input.entries].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
  return sorted.map((e): ICalEvent => {
    const type = map.get(e.code);
    // Stable UID: person + day (+ running index when a day holds two entries). A changed shift on the
    // same day keeps its UID, so calendars update the event instead of adding a second one.
    const n = seen.get(e.date) ?? 0;
    seen.set(e.date, n + 1);
    const uid = `${input.personId}-${e.date.replace(/-/g, '')}${n ? `-${n + 1}` : ''}@${domain}`;
    const where = [e.unitLabel, e.post].filter(Boolean).join(' · ');
    const base = {
      uid, date: e.date, code: e.code, sequence: e.versionNumber,
      kind: type?.kind ?? ('unknown' as const),
    };
    const name = type?.name ?? 'Neznana koda';
    const times = type && type.kind === 'shift' ? shiftTimes(type, e.date, input.holidays) : null;
    if (!times) {
      const lines = [name, where, `Različica urnika: ${e.versionNumber}`].filter(Boolean);
      return {
        ...base, allDay: true, endDateExclusive: addDays(e.date, 1),
        summary: type?.kind === 'absence' ? `${e.code} – ${name}` : `${e.code} ${name}`.trim(),
        description: lines.join('\n'),
      };
    }
    const overnight = times.end <= times.start;
    const endDate = overnight ? addDays(e.date, 1) : e.date;
    const durationHours = (utcMillis(endDate, times.end) - utcMillis(e.date, times.start)) / 3_600_000;
    const lines = [
      name, where, `${times.start.replace(':', '.')}–${times.end.replace(':', '.')} (${formatHours(durationHours)} h)`,
      `Različica urnika: ${e.versionNumber}`,
    ].filter(Boolean);
    return {
      ...base, allDay: false, start: `${e.date}T${times.start}`, end: `${endDate}T${times.end}`,
      durationHours, summary: `${e.code} ${times.start.replace(':', '.')}–${times.end.replace(':', '.')}`,
      description: lines.join('\n'),
    };
  });
}

function formatHours(h: number): string {
  return String(Math.round(h * 100) / 100).replace('.', ',');
}

/** RFC 5545 TEXT escaping. */
export function escapeICalText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold content lines to at most 75 octets (UTF-8), continuation lines start with a space. */
export function foldICalLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '', curBytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = ''; curBytes = 0; limit = 74; // the leading space of a continuation line counts
    }
    cur += ch; curBytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  `TZID:${ICAL_TZID}`,
  `X-LIC-LOCATION:${ICAL_TZID}`,
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

const compactDate = (d: ISODate) => d.replace(/-/g, '');
const compactLocal = (dt: string) => `${dt.slice(0, 10).replace(/-/g, '')}T${dt.slice(11, 13)}${dt.slice(14, 16)}00`;
function utcStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** The .ics text (CRLF line ends, folded lines). */
export function generateICal(input: ICalInput): string {
  const stamp = utcStamp(input.now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Urnik UC//Urnik zdravnikov//SL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeICalText(input.calendarName ?? `Urnik UC – ${input.personName}`)}`,
    `X-WR-TIMEZONE:${ICAL_TZID}`,
    ...VTIMEZONE,
  ];
  for (const ev of buildICalEvents(input)) {
    lines.push('BEGIN:VEVENT', `UID:${ev.uid}`, `DTSTAMP:${stamp}`, `SEQUENCE:${ev.sequence}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(ev.date)}`, `DTEND;VALUE=DATE:${compactDate(ev.endDateExclusive!)}`);
      // Absences and days without times must not block the calendar as "busy".
      lines.push(ev.kind === 'shift' ? 'TRANSP:OPAQUE' : 'TRANSP:TRANSPARENT');
    } else {
      lines.push(
        `DTSTART;TZID=${ICAL_TZID}:${compactLocal(ev.start!)}`,
        `DTEND;TZID=${ICAL_TZID}:${compactLocal(ev.end!)}`,
        'TRANSP:OPAQUE',
      );
    }
    lines.push(
      `SUMMARY:${escapeICalText(ev.summary)}`,
      `DESCRIPTION:${escapeICalText(ev.description)}`,
      `CATEGORIES:${ev.kind === 'absence' ? 'Odsotnost' : 'Izmena'}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldICalLine).join('\r\n') + '\r\n';
}

/**
 * Link that opens Google Calendar with the event filled in (no connector or sign-in by this app: the person confirms in Google).
 * Timed events use local wall time with ctz; all-day events use dates (end exclusive).
 */
export function googleCalendarUrl(ev: Pick<ICalEvent, 'summary' | 'description' | 'allDay' | 'start' | 'end' | 'date' | 'endDateExclusive'>): string {
  const t = (s: string) => `${s.replace(/[-:]/g, '').slice(0, 13)}00`;
  const dates = ev.allDay || !ev.start || !ev.end
    ? `${ev.date.replace(/-/g, '')}/${(ev.endDateExclusive ?? addDays(ev.date, 1)).replace(/-/g, '')}`
    : `${t(ev.start)}/${t(ev.end)}`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.summary, dates, details: ev.description, ctz: ICAL_TZID });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
