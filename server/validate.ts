// Shape checks of single rows, the same for everybody (the screens validate too, but the server never trusts them).
// A row that fails is refused with a plain Slovenian reason; nothing here changes a row.
import { WISH_TYPES } from '../src/domain/wishes';
import { orgMoveProblem } from '../src/domain/orgChart';
import { LEAVE_BLOCK_TEXT, leaveBlockAuto, leaveRangeProblem } from '../src/domain/leaveDays';
type Row = Record<string, any>;
type No = (why: string) => never;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const WISH_CODES = new Set(WISH_TYPES.map((t) => t.type as string));
const REQUEST_TYPES = new Set(['leave', 'sick', 'childcare', 'education', 'shift_wish', 'unavailable', 'swap', 'hours', 'other']);
export const AVATAR = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/** A real calendar day in 1990..2100 (rejects 2027-02-30, 0001-01-01, markup). */
export function validDate(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const y = Number(s.slice(0, 4));
  if (y < 1990 || y > 2100) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
export const validMonth = (s: unknown): s is string => typeof s === 'string' && MONTH.test(s) && Number(s.slice(0, 4)) >= 1990 && Number(s.slice(0, 4)) <= 2100;
const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const optNum = (v: unknown, lo: number, hi: number) => v === undefined || num(v, lo, hi);
const optStr = (v: unknown, max: number) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);

export function checkRowShape(table: string, row: Row, no: No) {
  switch (table) {
    case 'wishes':
      if (!validDate(row.date)) no('Datum želje ni veljaven.');
      if (typeof row.type !== 'string' || !WISH_CODES.has(row.type)) no('Vrsta želje ni veljavna.');
      if (row.priority !== undefined && row.priority !== 'must' && row.priority !== 'nice') no('Prednost želje ni veljavna.');
      if (!optStr(row.label, 60) || !optStr(row.note, 500) || !optStr(row.altGroup, 60)) no('Besedilo želje ni veljavno.');
      for (const f of ['from', 'to']) if (row[f] !== undefined && row[f] !== null && row[f] !== '' && !(typeof row[f] === 'string' && HHMM.test(row[f]))) no('Ura želje ni veljavna.');
      return;
    case 'persons':
      if (!optNum(row.leaveAllocated2027, 0, 60) || !optNum(row.leaveCarryOver2026, 0, 90)) no('Število dni dopusta ni veljavno.');
      return;
    case 'wishSubmissions':
      if (!validMonth(row.month)) no('Mesec oddaje ni veljaven.');
      if (row.status !== 'draft' && row.status !== 'submitted') no('Stanje oddaje ni veljavno.');
      if (!optNum(row.wantedDayShifts, 0, 40) || !optNum(row.wantedNightShifts, 0, 40)) no('Število želenih izmen ni veljavno.');
      return;
    case 'requests': {
      if (typeof row.type !== 'string' || !REQUEST_TYPES.has(row.type)) no('Vrsta zahteve ni veljavna.');
      if (!validDate(row.from) || !validDate(row.to)) no('Datum zahteve ni veljaven.');
      if (row.to < row.from) no('Konec zahteve ne more biti pred začetkom.');
      if (days(row.from, row.to) > 92) no('Zahteva je lahko dolga največ tri mesece.');
      if (row.hours !== undefined && !num(row.hours, -100, 100)) no('Število ur ni veljavno.');
      return;
    }
    case 'sickReports':
      if (!validDate(row.from) || !validDate(row.to)) no('Datum bolniške ni veljaven.');
      if (row.to < row.from) no('Konec bolniške ne more biti pred začetkom.');
      if (days(row.from, row.to) > 60) no('Bolniška je lahko dolga največ 60 dni.');
      return;
    case 'payslips': {
      // The income-tax template of a year is kept as a payslip row of kind 'tax' with month "yyyy-00" and string fields.
      if (row.kind === 'tax') {
        if (typeof row.month !== 'string' || !/^20\d\d-00$/.test(row.month)) no('Mesec plačilne liste ni veljaven.');
        const tf = row.taxFields;
        if (tf !== undefined && (!tf || typeof tf !== 'object' || Array.isArray(tf) || Object.values(tf).some((v) => typeof v !== 'string' || v.length > 2000))) no('Podatki dohodnine niso veljavni.');
      } else if (!validMonth(row.month)) no('Mesec plačilne liste ni veljaven.');
      for (const f of ['gross', 'net', 'contributions', 'incomeTax', 'allowances', 'travel', 'meal', 'oneOff', 'otherNet']) {
        if (f === 'otherNet' && row[f] === undefined) continue;
        if (!num(row[f], 0, 1_000_000)) no('Znesek na plačilni listi ni veljaven.');
      }
      if (row.details !== undefined) {
        const d = row.details;
        if (!d || typeof d !== 'object' || Array.isArray(d)) no('Podatki plačilne liste niso veljavni.');
        for (const v of Object.values(d)) if (!num(v, 0, 100_000)) no('Podatki plačilne liste niso veljavni.');
      }
      return;
    }
    case 'timeAdjustments':
      if (!validMonth(row.month)) no('Mesec popravka ur ni veljaven.');
      if (!num(row.hours, -300, 300)) no('Število ur mora biti med −300 in 300.');
      return;
    case 'payRates': {
      for (const f of ['overtimePct', 'nightPct', 'sundayPct', 'holidayPct', 'dutyPct', 'standbyHourly']) if (row[f] !== undefined && !num(row[f], 0, 10_000)) no('Postavka ni veljavna.');
      if (row.hourly !== undefined) {
        if (!row.hourly || typeof row.hourly !== 'object' || Array.isArray(row.hourly)) no('Urne postavke niso veljavne.');
        for (const v of Object.values(row.hourly)) if (!num(v, 0, 10_000)) no('Urna postavka ni veljavna.');
      }
      return;
    }
    default:
  }
}

/** Own-profile fields an employee sends: names, avatar, phone. Only what changed is checked, so an old odd value never blocks the save. */
export function checkProfile(prev: Row, next: Row, others: Row[], no: No) {
  const changed = (f: string) => JSON.stringify(prev[f] ?? null) !== JSON.stringify(next[f] ?? null);
  const name = (f: string, min: number) => {
    if (!changed(f)) return;
    const v = next[f];
    if (typeof v !== 'string' || v.trim().length < min || v.length > 60 || /[<>\u0000-\u001f]/.test(v)) no('Ime naj ima od 2 do 60 znakov, brez znakov < in >.');
  };
  name('firstName', 1); name('lastName', 1); name('displayName', 2);
  if (changed('displayName')) {
    const mine = String(next.displayName).trim().toLowerCase();
    if (others.some((p) => p.id !== prev.id && String(p.displayName ?? '').trim().toLowerCase() === mine)) no('To ime že uporablja druga oseba.');
  }
  if (changed('avatar') && next.avatar != null && next.avatar !== '') {
    // A built-in picture ({ kind: 'preset', id }) or an uploaded image as a data URL; nothing else (no javascript: or svg).
    const a = next.avatar;
    const preset = a && typeof a === 'object' && !Array.isArray(a) && a.kind === 'preset' && typeof a.id === 'string' && a.id.length <= 40;
    const upload = typeof a === 'string' && a.length <= 400_000 && AVATAR.test(a);
    if (!preset && !upload) no('Slika profila mora biti vgrajena slika ali PNG, JPEG, WebP ali GIF.');
  }
  if (changed('phone') && next.phone != null && !(typeof next.phone === 'string' && /^\+?[\d\s/()-]{0,20}$/.test(next.phone))) no('Telefonska številka ni veljavna.');
}

/**
 * Leave (LD) is never entered on a Saturday, Sunday or public holiday (decision 24. 12. 2026). Only what is NEW or
 * CHANGED is checked: an old row that already sits on such a day stays untouched and can still be removed.
 */
export function checkLeaveDay(table: string, prev: Row | undefined, row: Row | undefined, no: No, all?: Row[]) {
  if (!row) return;
  if (table === 'wishes' || table === 'assignments') {
    const isLeave = (r: Row) => (table === 'wishes' ? r.type : r.code) === 'LD';
    if (!isLeave(row) || typeof row.date !== 'string') return;
    if (prev && isLeave(prev) && prev.date === row.date) return;
    // A copy of a draft carries old rows over: the same person already has leave that day in another version.
    if (table === 'assignments' && (all ?? []).some((a) => a.personId === row.personId && a.date === row.date && a.code === 'LD')) return;
    if (row.source === 'import') return;
    const why = leaveBlockAuto(row.date);
    if (why) no(`Dopusta ni mogoče vpisati na ta dan: ${LEAVE_BLOCK_TEXT[why]}.`);
  } else if (table === 'requests' && row.type === 'leave') {
    if (prev && prev.type === 'leave' && prev.from === row.from && prev.to === row.to) return;
    const why = leaveRangeProblem(row.from, row.to);
    if (why) no(why);
  }
}

/** Organigram placement: a known active parent, no cycle, a sane order. Only checked when the placement changed, so old data never blocks a save. */
export function checkOrg(prev: Row | undefined, row: Row, persons: Row[], no: No) {
  const changed = (f: string) => JSON.stringify(prev?.[f] ?? null) !== JSON.stringify(row[f] ?? null);
  if (!changed('orgParentId') && !changed('orgOrder')) return;
  if (row.orgOrder !== undefined && !(typeof row.orgOrder === 'number' && Number.isInteger(row.orgOrder) && row.orgOrder >= 0 && row.orgOrder <= 100000)) no('Vrstni red v organigramu ni veljaven.');
  if (row.orgParentId === undefined || row.orgParentId === null) return;
  if (typeof row.orgParentId !== 'string') no('Nadrejeni v organigramu ni veljaven.');
  const why = orgMoveProblem(persons.map((p) => (p.id === row.id ? { ...p, ...row } : p)) as any, row.id, row.orgParentId);
  if (why) no(why);
}
