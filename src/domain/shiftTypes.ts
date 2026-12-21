import type { ShiftType } from './types';

const day = '#fff4c2', night = '#1d1d1d', ezp = '#dfe9ff', abs = '#e9e9e9';

/** Default shift code list (editable later in settings). Source: SKILL.md. */
export const DEFAULT_SHIFT_TYPES: ShiftType[] = [
  ...[1, 2, 3, 4].map((n): ShiftType => ({
    code: `BD${n}`, name: `EzB dnevna ${n}`, unit: 'EZB', kind: 'shift', start: '07:00', end: '19:00',
    creditHours: 12, isNight: false, group: 'BD', color: day,
  })),
  ...[1, 2].map((n): ShiftType => ({
    code: `BN${n}`, name: `EzB nočna ${n}`, unit: 'EZB', kind: 'shift', start: '19:00', end: '07:00',
    creditHours: 12, isNight: true, group: 'BN', color: night,
  })),
  { code: 'PA1D', name: 'EzP ambulanta dnevna 1', unit: 'EZP', kind: 'shift', start: '07:30', end: '15:30',
    weekendStart: '07:30', weekendEnd: '19:30', creditHours: 12, isNight: false, group: 'PA1D', color: ezp },
  { code: 'PA2D', name: 'EzP ambulanta dnevna 2', unit: 'EZP', kind: 'shift', start: '07:30', end: '15:30',
    weekendStart: '10:00', weekendEnd: '22:00', creditHours: 12, isNight: false, group: 'PA2D', color: ezp },
  { code: 'PAN', name: 'EzP nočna', unit: 'EZP', kind: 'shift', start: '15:30', end: '07:30',
    weekendStart: '19:30', weekendEnd: '07:30', creditHours: 12, isNight: true, group: 'PAN', color: night },
  { code: 'PA1N', name: 'EzP nočna 1', unit: 'EZP', kind: 'shift', start: '19:00', end: '07:00', creditHours: 12, isNight: true, group: 'PAN', color: night, assumption: true },
  { code: 'PON', name: 'Opazovalnica nočna', unit: 'POD', kind: 'shift', start: '19:00', end: '08:30', creditHours: 12, isNight: true, group: 'PON', color: '#dff4e7' },
  { code: 'MOPD', name: 'EzP operacijska dnevna', unit: 'EZP', kind: 'shift', creditHours: 12, isNight: false, group: 'MOP', color: ezp, assumption: true },
  { code: 'POD', name: 'Opazovalnica', unit: 'POD', kind: 'shift', start: '10:00', end: '22:00',
    creditHours: 12, isNight: false, group: 'POD', color: '#dff4e7' },
  { code: 'MOP', name: 'EzP operacijska', unit: 'EZP', kind: 'shift', creditHours: 12, isNight: false, group: 'MOP', color: ezp },
  { code: 'MK', name: 'Dežurstvo MK', unit: 'MK', kind: 'shift', payKind: 'duty', start: '15:30', end: '08:30',
    creditHours: 12, isNight: true, group: 'MK', color: night, assumption: true },
  { code: 'ADM', name: 'Administrativni dan', unit: null, kind: 'shift', creditHours: 12, isNight: false, group: 'ADM', color: '#f3f3f3' },
  { code: 'V', name: 'V (posebna izmena)', unit: null, kind: 'shift', creditHours: 12, isNight: false, group: 'V', color: '#f3f3f3', assumption: true },
  { code: 'BD-8', name: 'EzB dnevna 8 ur', unit: 'EZB', kind: 'shift', start: '07:00', end: '15:00', creditHours: 12, isNight: false, group: 'BD-8', color: day, assumption: true },
  { code: 'D', name: 'Krožeči dnevna', unit: 'EZB', kind: 'shift', start: '07:00', end: '19:00', creditHours: 12, isNight: false, group: 'D', color: day },
  { code: 'DD', name: 'Krožeči dodatna dnevna', unit: 'EZB', kind: 'shift', start: '10:00', end: '22:00', creditHours: 12, isNight: false, group: 'DD', color: day },
  { code: 'N', name: 'Krožeči nočna', unit: 'EZB', kind: 'shift', start: '19:00', end: '07:00', creditHours: 12, isNight: true, group: 'N', color: night },
  { code: 'LD', name: 'Letni dopust', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'LD', color: abs, assumption: true },
  { code: 'SI', name: 'Strokovno izobraževanje', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'SI', color: abs },
  { code: 'KU', name: 'Koriščenje ur', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'KU', color: abs },
  { code: 'NEGA', name: 'Nega otroka', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'NEGA', color: abs, assumption: true },
  { code: 'PRI', name: 'Pripravljenost', unit: null, kind: 'other', payKind: 'standby', start: '19:00', end: '07:00', creditHours: 0, isNight: false, group: 'PRI', color: abs, assumption: true },
  { code: 'BS', name: 'Bolniški stalež', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'BS', color: abs },
  { code: 'SV', name: 'Slovenska vojska', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'SV', color: abs },
  { code: 'PT', name: 'PT (posebna odsotnost)', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'PT', color: abs, assumption: true },
  { code: 'ŠD', name: 'Študijski dopust', unit: null, kind: 'absence', creditHours: 8, isNight: false, group: 'ŠD', color: abs, assumption: true },
];

/** Excel data is not clean ("bn1", " Ld "): trim and upper-case before lookup. */
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function shiftTypeMap(types: ShiftType[]): Map<string, ShiftType> {
  return new Map(types.map((t) => [t.code, t]));
}
