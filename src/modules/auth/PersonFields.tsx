// Fields shared by registration, invitation and the admin edit dialog.
import { CATEGORIES, CATEGORY_LABELS, type FieldErrors } from '@/domain/accounts';
import type { PersonCategory, UnitId } from '@/domain/types';
import { Field, UnitChecks } from './ui';

export interface PersonDraft {
  firstName: string;
  lastName: string;
  email: string;
  category: PersonCategory | '';
  employmentPct: number;
  units: UnitId[];
}
export const EMPTY_DRAFT: PersonDraft = { firstName: '', lastName: '', email: '', category: '', employmentPct: 100, units: [] };

export function PersonFields({ value, onChange, errors }: { value: PersonDraft; onChange: (next: PersonDraft) => void; errors: FieldErrors }) {
  const set = <K extends keyof PersonDraft>(k: K, v: PersonDraft[K]) => onChange({ ...value, [k]: v });
  return (
    <>
      <div className="auth-grid2">
        <Field label="Ime" error={errors.firstName}>
          {(p) => <input {...p} value={value.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="given-name" />}
        </Field>
        <Field label="Priimek" error={errors.lastName}>
          {(p) => <input {...p} value={value.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="family-name" />}
        </Field>
      </div>
      <Field label="E-naslov" error={errors.email} hint="Službeni naslov ima prednost, zasebni je dovoljen.">
        {(p) => <input {...p} type="email" inputMode="email" value={value.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />}
      </Field>
      <div className="auth-grid2">
        <Field label="Kategorija" error={errors.category}>
          {(p) => (
            <select {...p} value={value.category} onChange={(e) => set('category', e.target.value as PersonCategory | '')}>
              <option value="">Izberi …</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          )}
        </Field>
        <Field label="Delež zaposlitve (%)" error={errors.employmentPct}>
          {(p) => <input {...p} type="number" inputMode="decimal" min={1} max={100} step={1} value={Number.isFinite(value.employmentPct) ? value.employmentPct : ''} onChange={(e) => set('employmentPct', e.target.value === '' ? NaN : Number(e.target.value))} />}
        </Field>
      </div>
      <UnitChecks legend="Enote, v katerih delam" value={value.units} onChange={(u) => set('units', u)} error={errors.units} />
    </>
  );
}
