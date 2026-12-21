import { describe, expect, it } from 'vitest';
import { buildICalEvents, escapeICalText, foldICalLine, generateICal, ljubljanaOffsetHours, shiftTimes, type ICalInput } from './ical';
import { DEFAULT_SHIFT_TYPES } from './shiftTypes';
import { slovenianHolidays } from './holidays';

const holidays = slovenianHolidays(2027);
const base: Omit<ICalInput, 'entries'> = {
  personId: 'SPEC01', personName: 'Specialist 01', shiftTypes: DEFAULT_SHIFT_TYPES, holidays,
  now: new Date('2026-12-22T10:00:00Z'),
};
const unfold = (ics: string) => ics.replace(/\r\n /g, '');
const eventBlock = (ics: string, uid: string) => {
  const text = unfold(ics);
  const at = text.indexOf(`UID:${uid}`);
  return text.slice(text.lastIndexOf('BEGIN:VEVENT', at), text.indexOf('END:VEVENT', at));
};

describe('iCal generator', () => {
  it('writes a day shift with local times and the time zone definition', () => {
    const ics = generateICal({ ...base, entries: [{ date: '2027-01-05', code: 'BD1', versionNumber: 1, unitLabel: 'EzB' }] });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/Ljubljana');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU');
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU');
    const ev = eventBlock(ics, 'SPEC01-20270105@urnik-uc.invalid');
    expect(ev).toContain('DTSTART;TZID=Europe/Ljubljana:20270105T070000');
    expect(ev).toContain('DTEND;TZID=Europe/Ljubljana:20270105T190000');
    expect(ev).toContain('SUMMARY:BD1 07.00–19.00');
    expect(ev).toContain('SEQUENCE:1');
    expect(ev).toContain('DTSTAMP:20261222T100000Z');
  });

  it('ends a night shift on the next day, also across the end of the month', () => {
    const [ev] = buildICalEvents({ ...base, entries: [{ date: '2027-01-31', code: 'BN1', versionNumber: 1 }] });
    expect(ev.start).toBe('2027-01-31T19:00');
    expect(ev.end).toBe('2027-02-01T07:00');
    expect(ev.durationHours).toBe(12);
    const ics = generateICal({ ...base, entries: [{ date: '2027-01-31', code: 'BN1', versionNumber: 1 }] });
    expect(ics).toContain('DTEND;TZID=Europe/Ljubljana:20270201T070000');
  });

  it('keeps wall-clock times over the change to summer time (the night is one hour shorter)', () => {
    // Summer time 2027 starts on Sunday 28 March at 02:00.
    expect(ljubljanaOffsetHours('2027-03-28', '01:59')).toBe(1);
    expect(ljubljanaOffsetHours('2027-03-28', '03:00')).toBe(2);
    expect(ljubljanaOffsetHours('2027-10-31', '02:30')).toBe(2);
    expect(ljubljanaOffsetHours('2027-10-31', '03:00')).toBe(1);
    const [spring] = buildICalEvents({ ...base, entries: [{ date: '2027-03-27', code: 'BN1', versionNumber: 2 }] });
    expect(spring.start).toBe('2027-03-27T19:00');
    expect(spring.end).toBe('2027-03-28T07:00');
    expect(spring.durationHours).toBe(11);
    const [autumn] = buildICalEvents({ ...base, entries: [{ date: '2027-10-30', code: 'BN1', versionNumber: 2 }] });
    expect(autumn.durationHours).toBe(13);
    const ics = generateICal({ ...base, entries: [{ date: '2027-03-27', code: 'BN1', versionNumber: 2 }] });
    expect(ics).toContain('DTSTART;TZID=Europe/Ljubljana:20270327T190000');
    expect(ics).toContain('DTEND;TZID=Europe/Ljubljana:20270328T070000');
    expect(ics).not.toMatch(/DTSTART[^\r]*Z\r\n/); // never floating UTC for shifts
  });

  it('uses weekend and holiday times where they differ', () => {
    const pa1d = DEFAULT_SHIFT_TYPES.find((t) => t.code === 'PA1D')!;
    expect(shiftTimes(pa1d, '2027-01-05', holidays)).toEqual({ start: '07:30', end: '15:30' }); // Tuesday
    expect(shiftTimes(pa1d, '2027-01-09', holidays)).toEqual({ start: '07:30', end: '19:30' }); // Saturday
    expect(shiftTimes(pa1d, '2027-01-01', holidays)).toEqual({ start: '07:30', end: '19:30' }); // Friday, holiday
    const events = buildICalEvents({
      ...base,
      entries: [
        { date: '2027-01-08', code: 'PAN', versionNumber: 1 }, // Friday: weekday times
        { date: '2027-01-09', code: 'PAN', versionNumber: 1 }, // Saturday: weekend times
      ],
    });
    expect([events[0].start, events[0].end]).toEqual(['2027-01-08T15:30', '2027-01-09T07:30']);
    expect([events[1].start, events[1].end]).toEqual(['2027-01-09T19:30', '2027-01-10T07:30']);
  });

  it('writes absences and shifts without times as all-day events', () => {
    const ics = generateICal({
      ...base,
      entries: [
        { date: '2027-01-11', code: 'LD', versionNumber: 1 },
        { date: '2027-01-12', code: 'ADM', versionNumber: 1 },
      ],
    });
    const ld = eventBlock(ics, 'SPEC01-20270111@urnik-uc.invalid');
    expect(ld).toContain('DTSTART;VALUE=DATE:20270111');
    expect(ld).toContain('DTEND;VALUE=DATE:20270112');
    expect(ld).toContain('SUMMARY:LD – Letni dopust');
    expect(ld).toContain('TRANSP:TRANSPARENT');
    expect(ld).toContain('CATEGORIES:Odsotnost');
    expect(eventBlock(ics, 'SPEC01-20270112@urnik-uc.invalid')).toContain('DTSTART;VALUE=DATE:20270112');
  });

  it('keeps UIDs stable and raises SEQUENCE with the version number', () => {
    const v1 = buildICalEvents({ ...base, entries: [{ date: '2027-01-05', code: 'BD1', versionNumber: 1 }] });
    const v2 = buildICalEvents({ ...base, now: new Date('2027-01-03T08:00:00Z'), entries: [{ date: '2027-01-05', code: 'BN1', versionNumber: 2 }] });
    expect(v2[0].uid).toBe(v1[0].uid);
    expect(v1[0].sequence).toBe(1);
    expect(v2[0].sequence).toBe(2);
    const two = buildICalEvents({ ...base, entries: [{ date: '2027-01-05', code: 'BD1', versionNumber: 1 }, { date: '2027-01-05', code: 'MK', versionNumber: 1 }] });
    expect(new Set(two.map((e) => e.uid)).size).toBe(2);
  });

  it('escapes text and folds long lines to 75 octets', () => {
    expect(escapeICalText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const folded = foldICalLine(`DESCRIPTION:${'čšž'.repeat(40)}`);
    const enc = new TextEncoder();
    for (const l of folded.split('\r\n')) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(`DESCRIPTION:${'čšž'.repeat(40)}`);
    const ics = generateICal({ ...base, personName: 'Žarnica Čebula', entries: [{ date: '2027-01-05', code: 'XX', versionNumber: 1 }] });
    for (const l of ics.split('\r\n')) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    expect(unfold(ics)).toContain('X-WR-CALNAME:Urnik UC – Žarnica Čebula');
    expect(unfold(ics)).toContain('SUMMARY:XX Neznana koda');
  });
});

describe('googleCalendarUrl', () => {
  it('fills a timed event in local time and an all-day event with an exclusive end', async () => {
    const { googleCalendarUrl } = await import('./ical');
    const timed = new URL(googleCalendarUrl({ summary: 'D 07.00–19.00', description: 'x', allDay: false, start: '2026-12-21T07:00', end: '2026-12-21T19:00', date: '2026-12-21' }));
    expect(timed.searchParams.get('dates')).toBe('20261221T070000/20261221T190000');
    expect(timed.searchParams.get('ctz')).toBe('Europe/Ljubljana');
    const day = new URL(googleCalendarUrl({ summary: 'LD', description: '', allDay: true, date: '2026-12-31' }));
    expect(day.searchParams.get('dates')).toBe('20261231/20270101');
  });
});
