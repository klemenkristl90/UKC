// Income tax template values of one person and year, kept in the payslips table (owner only), not in the browser.
import { useCallback, useEffect, useMemo } from 'react';
import { db, useTable } from '@/data/db';
import { taxRowId } from '@/domain/payroll';
import type { Payslip } from '@/domain/types';

/** Values stored by an earlier version in localStorage; read once, moved into the table, then removed. */
function legacy(personId: string, year: number): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const keys: [string, string][] = [['raw', `ukc-tax-${personId}-${year}`], ['notes', `ukc-tax-${personId}-${year}-notes`],
      ['pdpz', `ukc-est-${personId}-${year}-pdpz`], ['dep', `ukc-est-${personId}-${year}-dep`], ['contract', `ukc-est-${personId}-${year}-contract`]];
    for (const [field, k] of keys) { const v = globalThis.localStorage?.getItem(k); if (v != null) out[field] = v; }
  } catch { /* no storage */ }
  return out;
}
function dropLegacy(personId: string, year: number) {
  try {
    for (const k of [`ukc-tax-${personId}-${year}`, `ukc-tax-${personId}-${year}-notes`, `ukc-est-${personId}-${year}-pdpz`, `ukc-est-${personId}-${year}-dep`, `ukc-est-${personId}-${year}-contract`]) globalThis.localStorage?.removeItem(k);
  } catch { /* no storage */ }
}

export function useTaxPrefs(personId: string, year: number): { get: (field: string, fallback?: string) => string; set: (field: string, value: string) => void } {
  const rows = useTable('payslips');
  const id = taxRowId(personId, year);
  const row = useMemo(() => rows.find((r) => r.id === id && r.personId === personId && r.kind === 'tax'), [rows, id, personId]);
  const write = useCallback((fields: Record<string, string>) => {
    const ex = db.get('payslips', id);
    const base: Payslip = ex ?? { id, personId, month: `${year}-00`, gross: 0, net: 0, contributions: 0, incomeTax: 0, allowances: 0, travel: 0, meal: 0, oneOff: 0, kind: 'tax', source: 'manual', createdAt: new Date().toISOString() };
    db.upsert('payslips', { ...base, taxFields: { ...(base.taxFields ?? {}), ...fields } });
  }, [id, personId, year]);
  // One-time move of older browser-only values into the table.
  useEffect(() => {
    if (row) return;
    const old = legacy(personId, year);
    if (Object.keys(old).length === 0) return;
    write(old); dropLegacy(personId, year);
  }, [row, personId, year, write]);
  return { get: (field, fallback = '') => row?.taxFields?.[field] ?? fallback, set: (field, value) => write({ [field]: value.slice(0, 2000) }) };
}
