// Payslip analysis. Pure functions; amounts in EUR. Personal data: only the owner sees them (see 0004_payslips.sql).
import type { Assignment, Holiday, Payslip, Person, ShiftType, YearMonth } from './types';
import { isWeekend, monthDates } from './dates';
import { isHoliday } from './holidays';
import { obligationHours } from './hours';
import { shiftTypeMap } from './shiftTypes';

export const PDF_MAX_CHARS = 1_400_000; // about 1 MB of PDF as a data URL (the server refuses more)
export const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SlipAnalysis {
  /** Gross -> net: what stays after contributions and income tax advance. */
  deductions: number;
  /** (contributions + tax) / gross, in percent. */
  burdenPct: number;
  /** net / gross, in percent. */
  netPct: number;
  /** allowances / gross, in percent. */
  allowancesPct: number;
  /** Total paid out: net plus non-taxable travel and meal. */
  payout: number;
  /** Change against the previous month (null when there is none). */
  grossDelta: number | null;
  netDelta: number | null;
  /** The net pay is below what gross - contributions - tax predicts (a difference to look at), in EUR; 0 when it matches. */
  unexplained: number;
}

/** Euro text that never throws: a missing or non-finite amount (bad data) shows as a dash. */
export function eurText(n: unknown): string {
  return typeof n === 'number' && Number.isFinite(n) ? `${n.toLocaleString('sl-SI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '–';
}

/** Real payslips of a person: drops the tax-template rows and rows with an invalid month or non-finite amounts. */
export function personalSlips(rows: Payslip[], personId: string): Payslip[] {
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return rows
    .filter((s) => s.personId === personId && s.kind !== 'tax' && typeof s.month === 'string' && /^\d{4}-\d{2}$/.test(s.month))
    .map((s) => {
      const fix = (v: unknown) => (num(v) ? (v as number) : 0);
      return { ...s, gross: fix(s.gross), net: fix(s.net), contributions: fix(s.contributions), incomeTax: fix(s.incomeTax), allowances: fix(s.allowances), travel: fix(s.travel), meal: fix(s.meal), oneOff: fix(s.oneOff), otherNet: s.otherNet === undefined ? undefined : fix(s.otherNet) };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** Id of the income tax template row of one person and year. */
export const taxRowId = (personId: string, year: number) => `tax-${personId}-${year}`;

const pct = (a: number, b: number) => (b > 0 ? round2((a / b) * 100) : 0);

export function analyseSlip(s: Payslip, prev?: Payslip): SlipAnalysis {
  const deductions = round2(s.contributions + s.incomeTax);
  return {
    deductions,
    burdenPct: pct(deductions, s.gross),
    netPct: pct(s.net - s.travel - s.meal - (s.otherNet ?? 0), s.gross),
    allowancesPct: pct(s.allowances, s.gross),
    // `net` is the amount paid out, travel and meal included (as on the payslip).
    payout: round2(s.net),
    grossDelta: prev ? round2(s.gross - prev.gross) : null,
    netDelta: prev ? round2(s.net - prev.net) : null,
    unexplained: round2(Math.abs(s.gross - deductions + s.travel + s.meal + (s.otherNet ?? 0) - s.net) > 1 ? s.gross - deductions + s.travel + s.meal + (s.otherNet ?? 0) - s.net : 0),
  };
}

export interface YearSummary {
  year: number;
  months: number;
  gross: number; net: number; contributions: number; incomeTax: number; allowances: number; travel: number; meal: number; oneOff: number;
  avgGross: number; avgNet: number;
  best: { month: YearMonth; gross: number } | null;
  missing: YearMonth[];
  /** Months whose amounts are an estimate. */
  estimated: YearMonth[];
}

export function yearSummary(slips: Payslip[], year: number): YearSummary {
  const list = slips.filter((s) => s.month.startsWith(`${year}-`)).sort((a, b) => a.month.localeCompare(b.month));
  const sum = (k: keyof Pick<Payslip, 'gross' | 'net' | 'contributions' | 'incomeTax' | 'allowances' | 'travel' | 'meal' | 'oneOff'>) => round2(list.reduce((n, s) => n + s[k], 0));
  const have = new Set(list.map((s) => s.month));
  const lastMonth = list.length ? Number(list[list.length - 1].month.slice(5, 7)) : 0;
  const missing = Array.from({ length: lastMonth }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((m) => !have.has(m));
  const best = list.reduce<YearSummary['best']>((b, s) => (!b || s.gross > b.gross ? { month: s.month, gross: s.gross } : b), null);
  return {
    year, months: list.length, gross: sum('gross'), net: sum('net'), contributions: sum('contributions'), incomeTax: sum('incomeTax'),
    allowances: sum('allowances'), travel: sum('travel'), meal: sum('meal'), oneOff: sum('oneOff'),
    avgGross: list.length ? round2(sum('gross') / list.length) : 0, avgNet: list.length ? round2(sum('net') / list.length) : 0,
    best, missing, estimated: list.filter((x) => x.estimated).map((x) => x.month),
  };
}

/**
 * Income tax (dohodnina) template: what the payslips of the year add up to, plus fields the person fills in from the
 * FURS decision. No tax law numbers are built in: the assessed tax is entered by hand, the app only compares it with the advances.
 */
export interface TaxTemplate {
  year: number;
  /** Advances paid over the year (sum of the payslips). */
  advancePaid: number;
  /** Entered from the FURS decision (odločba) or the informative calculation. Null = not entered yet. */
  assessed: number | null;
  /** Positive = refund, negative = extra to pay. */
  difference: number | null;
}
export function taxTemplate(slips: Payslip[], year: number, assessed: number | null): TaxTemplate {
  const advancePaid = yearSummary(slips, year).incomeTax;
  return { year, advancePaid, assessed, difference: assessed === null ? null : round2(advancePaid - assessed) };
}

/** Field names a Gmail import (Claude skill) writes: the JSON contract of "Uvoz iz JSON". */
export const IMPORT_FIELDS = ['month', 'gross', 'net', 'contributions', 'incomeTax', 'allowances', 'travel', 'meal', 'oneOff', 'note'] as const;

/** Validates one imported object; returns the payslip fields or an error text. */
export function parseImport(o: unknown): { ok: true; slip: Omit<Payslip, 'id' | 'personId' | 'createdAt' | 'source'> } | { ok: false; error: string } {
  if (!o || typeof o !== 'object') return { ok: false, error: 'Ni objekt.' };
  const r = o as Record<string, unknown>;
  if (typeof r.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) return { ok: false, error: 'Polje month mora biti oblike LLLL-MM.' };
  const n = (k: string) => (r[k] === undefined || r[k] === null || r[k] === '' ? 0 : Number(String(r[k]).replace(',', '.')));
  const nums = { gross: n('gross'), net: n('net'), contributions: n('contributions'), incomeTax: n('incomeTax'), allowances: n('allowances'), travel: n('travel'), meal: n('meal'), oneOff: n('oneOff') };
  for (const [k, v] of Object.entries(nums)) if (!Number.isFinite(v) || v < 0 || v > 1_000_000) return { ok: false, error: `Polje ${k} ni veljavno število.` };
  if (nums.gross === 0 && nums.net === 0) return { ok: false, error: 'Manjka bruto ali neto.' };
  const fileData = typeof r.fileData === 'string' && /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(r.fileData) && r.fileData.length <= PDF_MAX_CHARS ? r.fileData : undefined;
  const dr = r.details && typeof r.details === 'object' ? (r.details as Record<string, unknown>) : {};
  const details: Payslip['details'] = {};
  for (const k of ['hours', 'leaveHours', 'holidayHours', 'sickHours', 'nightHours', 'mealDays', 'travelDays'] as const) {
    const v = dr[k] === undefined || dr[k] === '' ? NaN : Number(String(dr[k]).replace(',', '.'));
    if (Number.isFinite(v) && v >= 0 && v < 100000) details[k] = v;
  }
  return { ok: true, slip: { month: r.month, ...nums, ...(Object.keys(details).length ? { details } : {}), note: typeof r.note === 'string' ? r.note.slice(0, 300) : undefined, fileName: fileData && typeof r.fileName === 'string' ? r.fileName.slice(0, 120) : undefined, fileData } };
}

// ---------- check of a payslip against the published schedule ----------
// The rules are fixed here (no settings): what is compared and how. Informative only; the collective agreement and the
// employer's payroll decide. Tolerance for hours is 0.5 h.

export interface ScheduleFacts {
  /** Obligation (fond ur) of the month for this person: working days × 8 h × share. */
  fond: number;
  /** Leave (LD) days, sick (BS) days, holidays that fall on a working day. */
  leaveDays: number; sickDays: number; holidayWorkdays: number;
  /** Days with a shift (a night shift counts on the day it starts) and number of night shifts. */
  shiftDays: number; nightShifts: number; shiftHours: number;
}

export type CheckStatus = 'ok' | 'warn' | 'info';
export interface CheckResult { rule: string; expected: string; actual: string; status: CheckStatus; hint: string }

const NEAR = 0.5;
const h = (n: number) => `${String(round2(n)).replace('.', ',')} h`;
const d = (n: number) => `${n} dni`;

export function checkSlipAgainstSchedule(slip: Payslip, f: ScheduleFacts): CheckResult[] {
  const det = slip.details ?? {};
  const out: CheckResult[] = [];
  const cmp = (rule: string, expected: number, actual: number | undefined, fmt: (n: number) => string, tol: number, hint: string, info = false) => {
    if (actual === undefined) { out.push({ rule, expected: fmt(expected), actual: 'ni vnešeno', status: 'info', hint: 'Vpiši vrednost s plačilne liste, da se preveri.' }); return; }
    const ok = Math.abs(expected - actual) <= tol;
    out.push({ rule, expected: fmt(expected), actual: fmt(actual), status: ok ? 'ok' : info ? 'info' : 'warn', hint: ok ? '' : hint });
  };
  cmp('Plačane ure = fond ur meseca', f.fond, det.hours, h, NEAR, 'Fond ur je delovni dnevi × 8 h × delež zaposlitve. Razlika je lahko zaradi preseka urnika ali popravka obračuna.');
  cmp('Ure dopusta = dnevi dopusta (LD) × 8', f.leaveDays * 8, det.leaveHours, h, NEAR, `V urniku je ${d(f.leaveDays)} dopusta. Preveri, ali je dopust pravilno obračunan.`);
  cmp('Ure bolniške = dnevi bolniške (BS) × 8', f.sickDays * 8, det.sickHours, h, NEAR, `V urniku je ${d(f.sickDays)} bolniške. Bolniško odsotnost obračuna ZZZS ali delodajalec, preveri vir.`);
  cmp('Ure praznikov = prazniki med tednom × 8', f.holidayWorkdays * 8, det.holidayHours, h, NEAR, 'Plačan praznik se obračuna za praznike, ki padejo na delovni dan.');
  cmp('Nočno delo = nočne izmene × 8 h (22–06)', f.nightShifts * 8, det.nightHours, h, 8, 'Ocena: ena nočna izmena ima 8 ur med 22. in 6. uro. Razlika več kot ena izmena je vredna pregleda.', true);
  cmp('Dnevi prehrane = dnevi z izmeno', f.shiftDays, det.mealDays, d, 0, 'Prehrana se plača za dneve prisotnosti. Preveri dneve odsotnosti ali nočne izmene čez polnoč.', true);
  cmp('Dnevi prevoza = dnevi z izmeno', f.shiftDays, det.travelDays, d, 0, 'Prevoz se plača za dneve prihoda na delo.', true);
  if (slip.net > 0 && slip.gross > 0 && slip.net > slip.gross + slip.travel + slip.meal) {
    out.push({ rule: 'Neto ne presega bruta', expected: 'največ bruto + povračila', actual: `${slip.net} €`, status: 'warn', hint: 'Neto je večji od bruta in povračil. Preveri vnos.' });
  }
  return out;
}

/** Facts of one person's published month for the payslip check. `assignments` are the person's own published ones. */
export function scheduleFactsFor(month: YearMonth, person: Pick<Person, 'employmentPct'>, assignments: Pick<Assignment, 'date' | 'code'>[], types: ShiftType[], holidays: Holiday[]): ScheduleFacts {
  const map = shiftTypeMap(types);
  const mine = assignments.filter((a) => a.date.startsWith(`${month}-`));
  const shifts = mine.filter((a) => map.get(a.code)?.kind === 'shift');
  return {
    fond: obligationHours(month, person.employmentPct, holidays),
    leaveDays: new Set(mine.filter((a) => a.code === 'LD').map((a) => a.date)).size,
    sickDays: new Set(mine.filter((a) => a.code === 'BS').map((a) => a.date)).size,
    holidayWorkdays: monthDates(month).filter((x) => !isWeekend(x) && isHoliday(x, holidays)).length,
    shiftDays: new Set(shifts.map((a) => a.date)).size,
    nightShifts: shifts.filter((a) => map.get(a.code)?.isNight).length,
    shiftHours: shifts.reduce((n, a) => n + (map.get(a.code)?.creditHours ?? 0), 0),
  };
}

// ---------- informative income tax estimate ----------
// Rates and brackets as used in the informative 2026 calculator the person's household keeps; marked unverified there for the top brackets,
// reliefs for dependants and the PDPZ ceiling. The result is only a guide; the FURS decision is the real number.
export const TAX_BRACKETS_2026: [upTo: number, rate: number][] = [[9721.43, 0.16], [28592.44, 0.26], [57184.88, 0.33], [82346.23, 0.39], [Number.MAX_SAFE_INTEGER, 0.5]];
export const GENERAL_RELIEF_2026 = 5551.93;
/** Contract work (podjemna pogodba, ZDoh-2 art. 38): 10 % normalised costs, health 6,36 %, pension 1 %; advance 25 %. */
export const CONTRACT = { costs: 0.1, health: 0.0636, pension: 0.01, advance: 0.25 };

export function taxByBrackets(base: number): number {
  let t = 0, lo = 0;
  for (const [hi, r] of TAX_BRACKETS_2026) { if (base > lo) t += (Math.min(base, hi) - lo) * r; lo = hi; }
  return round2(t);
}
/** One contract-work payment: gross -> tax base, advance and contributions. */
export function contractIncome(gross: number) {
  const costs = round2(gross * CONTRACT.costs), after = gross - costs;
  const contrib = round2(round2(after * CONTRACT.health) + round2(after * CONTRACT.pension));
  const base = round2(gross - costs - contrib);
  return { gross, base, contrib, advance: round2(base * CONTRACT.advance) };
}
export interface TaxEstimate { base: number; tax: number; advancePaid: number; difference: number; refund: boolean; contractGross: number }
/** `year` payslips + contract payments (gross) + user reliefs (PDPZ, dependants) -> estimate. difference > 0 = refund. */
export function estimateTax(slips: Payslip[], year: number, contractGross: number[], pdpz: number, dependants: number): TaxEstimate {
  const y = yearSummary(slips, year);
  const c = contractGross.map(contractIncome);
  const cBase = c.reduce((n, x) => n + x.base, 0), cAdv = c.reduce((n, x) => n + x.advance, 0);
  const base = round2(Math.max(0, y.gross - y.contributions - GENERAL_RELIEF_2026 - pdpz - dependants) + cBase);
  const tax = taxByBrackets(base);
  const advancePaid = round2(y.incomeTax + cAdv);
  const difference = round2(advancePaid - tax);
  return { base, tax, advancePaid, difference, refund: difference >= 0, contractGross: round2(contractGross.reduce((n, x) => n + x, 0)) };
}
