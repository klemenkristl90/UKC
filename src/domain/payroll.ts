// Payslip analysis. Pure functions; amounts in EUR. Personal data: only the owner sees them (see 0004_payslips.sql).
import type { Payslip, YearMonth } from './types';

export const PDF_MAX_CHARS = 3_400_000; // about 2.5 MB of PDF as a data URL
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

const pct = (a: number, b: number) => (b > 0 ? round2((a / b) * 100) : 0);

export function analyseSlip(s: Payslip, prev?: Payslip): SlipAnalysis {
  const deductions = round2(s.contributions + s.incomeTax);
  return {
    deductions,
    burdenPct: pct(deductions, s.gross),
    netPct: pct(s.net - s.travel - s.meal, s.gross),
    allowancesPct: pct(s.allowances, s.gross),
    payout: round2(s.net + s.travel + s.meal),
    grossDelta: prev ? round2(s.gross - prev.gross) : null,
    netDelta: prev ? round2(s.net - prev.net) : null,
    unexplained: round2(Math.abs(s.gross - deductions + s.travel + s.meal - s.net) > 1 ? s.gross - deductions + s.travel + s.meal - s.net : 0),
  };
}

export interface YearSummary {
  year: number;
  months: number;
  gross: number; net: number; contributions: number; incomeTax: number; allowances: number; travel: number; meal: number; oneOff: number;
  avgGross: number; avgNet: number;
  best: { month: YearMonth; gross: number } | null;
  missing: YearMonth[];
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
    best, missing,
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
  return { ok: true, slip: { month: r.month, ...nums, note: typeof r.note === 'string' ? r.note.slice(0, 300) : undefined, fileName: fileData && typeof r.fileName === 'string' ? r.fileName.slice(0, 120) : undefined, fileData } };
}
