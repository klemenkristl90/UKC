// Accounts and people: validation, defaults and the pasted-list import (M1). Pure functions.
import type { Person, PersonAvatar, PersonCategory, Role, UnitId, UserAccount } from './types';

export const CATEGORY_LABELS: Record<PersonCategory, string> = {
  specialist: 'Specialist',
  specializant: 'Specializant UM',
  rotating_specializant: 'Krožeči specializant',
  sekundarij: 'Sekundarij',
  pripravnik: 'Pripravnik',
  guest: 'Gost',
};
export const CATEGORIES = Object.keys(CATEGORY_LABELS) as PersonCategory[];

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: 'Vodja urnika',
  unit_editor: 'Urejevalec enote (stara vloga)',
  head: 'Vodja UC',
  employee: 'Zaposleni',
  rotating: 'Zaposleni (krožeči)',
};

export const STATUS_LABELS: Record<UserAccount['status'], string> = {
  invited: 'Povabljen',
  pending_approval: 'Čaka na odobritev',
  active: 'Aktiven',
  disabled: 'Onemogočen',
};
export function statusLabel(a: Pick<UserAccount, 'status' | 'rejected'>): string {
  return a.status === 'disabled' && a.rejected ? 'Zavrnjen' : STATUS_LABELS[a.status];
}

const ROTATING: PersonCategory[] = ['rotating_specializant', 'sekundarij', 'pripravnik', 'guest'];
export const isRotatingCategory = (c: PersonCategory) => ROTATING.includes(c);

/** Default role for a new account: everybody starts as Zaposleni (rotating staff differ by category and rotation profile only). */
export const defaultRole = (_c: PersonCategory): Role => 'employee';
/** Default units when none are given. Assumption: pripravniki go to PRIP, everyone else to EzB. */
export const defaultUnits = (c: PersonCategory): UnitId[] => (c === 'pripravnik' ? ['PRIP'] : ['EZB']);
/** Only specialists work alone by default; the admin can change it per person. */
export const defaultIndependent = (c: PersonCategory) => c === 'specialist';

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export function isValidEmail(e: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
}

export interface PersonInput {
  firstName: string;
  lastName: string;
  email: string;
  category: PersonCategory | '';
  employmentPct: number;
  units?: UnitId[];
}
export type FieldErrors = Partial<Record<'firstName' | 'lastName' | 'email' | 'category' | 'employmentPct' | 'units', string>>;

/** Checks a registration, invitation or profile edit. `ignoreEmail` = the person's own current address. */
export function validatePerson(input: PersonInput, takenEmails: string[], opts: { requireUnits?: boolean; ignoreEmail?: string } = {}): FieldErrors {
  const e: FieldErrors = {};
  if (!input.firstName.trim()) e.firstName = 'Vpiši ime.';
  if (!input.lastName.trim()) e.lastName = 'Vpiši priimek.';
  const mail = normalizeEmail(input.email);
  if (!mail) e.email = 'Vpiši e-naslov.';
  else if (!isValidEmail(mail)) e.email = 'E-naslov ni veljaven.';
  else if (mail !== normalizeEmail(opts.ignoreEmail ?? '') && takenEmails.some((t) => normalizeEmail(t) === mail)) {
    e.email = 'Račun s tem e-naslovom že obstaja.';
  }
  if (!input.category) e.category = 'Izberi kategorijo.';
  if (!Number.isFinite(input.employmentPct) || input.employmentPct < 1 || input.employmentPct > 100) {
    e.employmentPct = 'Delež zaposlitve je med 1 in 100 %.';
  }
  if (opts.requireUnits && !(input.units?.length)) e.units = 'Izberi vsaj eno enoto.';
  return e;
}

export function buildPerson(id: string, input: PersonInput & { category: PersonCategory }, active: boolean): Person {
  const firstName = input.firstName.trim(), lastName = input.lastName.trim();
  return {
    id, firstName, lastName, displayName: `${firstName} ${lastName}`.trim(), email: normalizeEmail(input.email),
    category: input.category, employmentPct: input.employmentPct,
    units: input.units?.length ? input.units : defaultUnits(input.category),
    independent: defaultIndependent(input.category), active,
  };
}

/** The app must keep at least one active superadmin. */
export function isLastSuperadmin(accounts: Pick<UserAccount, 'id' | 'status' | 'roles'>[], accountId: string): boolean {
  const admins = accounts.filter((a) => a.status === 'active' && a.roles.includes('superadmin'));
  return admins.length === 1 && admins[0].id === accountId;
}

// ---- Import of a pasted list (CSV / TSV: ime, priimek, e-naslov, kategorija, %) ----

const fold = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

const CATEGORY_WORDS: [RegExp, PersonCategory][] = [
  [/^(krozeci|krozeca|krozeci specializant.*|specializant drug.*|rotating.*)$/, 'rotating_specializant'],
  [/^(specialist|specialistka|specialist um)$/, 'specialist'],
  [/^(specializant|specializantka|specializant um|specializantka um)$/, 'specializant'],
  [/^(sekundarij|sekundarijka)$/, 'sekundarij'],
  [/^(pripravnik|pripravnica)$/, 'pripravnik'],
  [/^(gost|gostja|gostujoci|gostujoca|guest)$/, 'guest'],
];
export function parseCategory(text: string): PersonCategory | null {
  const t = fold(text);
  if ((CATEGORIES as string[]).includes(t)) return t as PersonCategory;
  return CATEGORY_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
}

/** "70", "70 %", "70,5", "0,7" (fraction) -> percent. Returns null when it is not a number in 1–100. */
export function parsePct(text: string): number | null {
  const t = text.replace('%', '').replace(',', '.').trim();
  if (!t || !/^\d+(\.\d+)?$/.test(t)) return null;
  let n = Number(t);
  if (n > 0 && n <= 1) n *= 100;
  n = Math.round(n * 10) / 10;
  return n >= 1 && n <= 100 ? n : null;
}

export function detectDelimiter(text: string): '\t' | ';' | ',' {
  const line = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  if (line.includes('\t')) return '\t';
  return (line.match(/;/g)?.length ?? 0) >= (line.match(/,/g)?.length ?? 0) && line.includes(';') ? ';' : ',';
}

/** Splits one line; supports "quoted, fields" with doubled quotes. */
export function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === delimiter) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

type Column = 'firstName' | 'lastName' | 'email' | 'category' | 'pct';
const DEFAULT_ORDER: Column[] = ['firstName', 'lastName', 'email', 'category', 'pct'];
const HEADER_WORDS: [RegExp, Column][] = [
  [/^(ime|first ?name)$/, 'firstName'],
  [/^(priimek|last ?name|surname)$/, 'lastName'],
  [/(mail|posta|naslov)/, 'email'],
  [/^(kategorija|category|vloga|naziv)$/, 'category'],
  [/(%|delez|odstotek|zaposlit|pct|percent)/, 'pct'],
];
function headerColumns(cells: string[]): (Column | null)[] | null {
  const cols = cells.map((c) => HEADER_WORDS.find(([re]) => re.test(fold(c)))?.[1] ?? null);
  // A header row names at least the e-mail and one name column, and holds no actual e-mail address.
  const ok = cols.includes('email') && (cols.includes('firstName') || cols.includes('lastName')) && !cells.some((c) => c.includes('@'));
  return ok ? cols : null;
}

export interface ImportRow {
  /** 1-based line number in the pasted text. */
  line: number;
  firstName: string;
  lastName: string;
  email: string;
  category: PersonCategory | null;
  categoryText: string;
  employmentPct: number;
  errors: string[];
  warnings: string[];
}
export interface ImportResult {
  delimiter: '\t' | ';' | ',';
  hasHeader: boolean;
  rows: ImportRow[];
  valid: ImportRow[];
  errorCount: number;
}

/**
 * Parses a pasted list. Columns: ime, priimek, e-naslov, kategorija, % (a header row may reorder them).
 * Rows with errors are reported and never imported. `existingEmails` = addresses already in the app.
 */
export function parsePeopleImport(text: string, existingEmails: string[] = []): ImportResult {
  const delimiter = detectDelimiter(text);
  const lines = text.split(/\r?\n/).map((raw, i) => ({ raw, line: i + 1 })).filter((l) => l.raw.trim());
  let order: (Column | null)[] = DEFAULT_ORDER;
  let hasHeader = false;
  if (lines.length) {
    const header = headerColumns(splitLine(lines[0].raw, delimiter));
    if (header) { order = header; hasHeader = true; lines.shift(); }
  }
  const taken = new Set(existingEmails.map(normalizeEmail));
  const seen = new Map<string, number>();
  const rows: ImportRow[] = lines.map(({ raw, line }) => {
    const cells = splitLine(raw, delimiter);
    const get = (c: Column) => { const i = order.indexOf(c); return i >= 0 ? cells[i] ?? '' : ''; };
    const errors: string[] = [], warnings: string[] = [];
    const firstName = get('firstName'), lastName = get('lastName');
    const email = normalizeEmail(get('email'));
    const categoryText = get('category'), pctText = get('pct');
    if (!firstName) errors.push('Manjka ime.');
    if (!lastName) errors.push('Manjka priimek.');
    if (!email) errors.push('Manjka e-naslov.');
    else if (!isValidEmail(email)) errors.push('E-naslov ni veljaven.');
    else if (taken.has(email)) errors.push('Oseba s tem e-naslovom že obstaja.');
    else if (seen.has(email)) errors.push(`E-naslov se ponovi (vrstica ${seen.get(email)}).`);
    else seen.set(email, line);
    const category = parseCategory(categoryText);
    if (!categoryText) errors.push('Manjka kategorija.');
    else if (!category) errors.push(`Neznana kategorija "${categoryText}".`);
    let employmentPct = 100;
    if (!pctText) warnings.push('Delež ni vpisan, privzeto 100 %.');
    else {
      const p = parsePct(pctText);
      if (p === null) errors.push(`Delež "${pctText}" ni število med 1 in 100.`);
      else employmentPct = p;
    }
    if (cells.length > order.length && cells.slice(order.length).some(Boolean)) warnings.push('Odvečni stolpci so prezrti.');
    return { line, firstName, lastName, email, category, categoryText, employmentPct, errors, warnings };
  });
  const valid = rows.filter((r) => !r.errors.length);
  return { delimiter, hasHeader, rows, valid, errorCount: rows.length - valid.length };
}

// ---------------------------------------------------------------- avatars

/** Built-in avatars: a colour from the app palette and a short symbol. Drawn in code (src/ui/Avatar.tsx), no image files. */
export const AVATAR_PRESETS: { id: string; label: string; bg: string; fg: string; symbol: string }[] = [
  { id: 'kri', label: 'Zdravniški križ', bg: '#00599c', fg: '#ffffff', symbol: '✚' },
  { id: 'steto', label: 'Stetoskop', bg: '#dde8fb', fg: '#00599c', symbol: '🩺' },
  { id: 'resilec', label: 'Reševalno vozilo', bg: '#fdecef', fg: '#b80f2f', symbol: '🚑' },
  { id: 'srce', label: 'Srce', bg: '#b80f2f', fg: '#ffffff', symbol: '🫀' },
  { id: 'pljuca', label: 'Pljuča', bg: '#fde3e8', fg: '#b80f2f', symbol: '🫁' },
  { id: 'mozgani', label: 'Možgani', bg: '#eadcf7', fg: '#4a2c7a', symbol: '🧠' },
  { id: 'kosti', label: 'Kost', bg: '#eef2f6', fg: '#16212d', symbol: '🦴' },
  { id: 'brizga', label: 'Injekcija', bg: '#d4f0ee', fg: '#0b4f52', symbol: '💉' },
  { id: 'tableta', label: 'Zdravilo', bg: '#fff1bf', fg: '#6b4a00', symbol: '💊' },
  { id: 'dnk', label: 'DNK', bg: '#0b7a3b', fg: '#ffffff', symbol: '🧬' },
  { id: 'mikroskop', label: 'Mikroskop', bg: '#22303f', fg: '#dde8fb', symbol: '🔬' },
  { id: 'obliz', label: 'Obliž', bg: '#fbe3c4', fg: '#7a4a00', symbol: '🩹' },
  { id: 'rentgen', label: 'Rentgen', bg: '#1b3352', fg: '#dde8fb', symbol: '🩻' },
  { id: 'termometer', label: 'Termometer', bg: '#d8f0f7', fg: '#0b4f52', symbol: '🌡' },
  { id: 'lisica', label: 'Lisica', bg: '#fbe3c4', fg: '#7a4a00', symbol: '🦊' },
  { id: 'panda', label: 'Panda', bg: '#eef2f6', fg: '#16212d', symbol: '🐼' },
  { id: 'sova', label: 'Sova', bg: '#22303f', fg: '#fff1bf', symbol: '🦉' },
  { id: 'pingvin', label: 'Pingvin', bg: '#d8f0f7', fg: '#1b3352', symbol: '🐧' },
  { id: 'zelva', label: 'Želva', bg: '#d6f0de', fg: '#0b7a3b', symbol: '🐢' },
  { id: 'metulj', label: 'Metulj', bg: '#eadcf7', fg: '#4a2c7a', symbol: '🦋' },
  { id: 'sonce', label: 'Sončnica', bg: '#fff1bf', fg: '#6b4a00', symbol: '🌻' },
  { id: 'list', label: 'List', bg: '#0b7a3b', fg: '#ffffff', symbol: '🌿' },
  { id: 'zvezda', label: 'Zvezda', bg: '#1b3352', fg: '#fff1bf', symbol: '⭐' },
  { id: 'kava', label: 'Kava', bg: '#4a2c1a', fg: '#fbe3c4', symbol: '☕' },
  { id: 'raketa', label: 'Raketa', bg: '#00599c', fg: '#ffffff', symbol: '🚀' },
  { id: 'gora', label: 'Gora', bg: '#dde8fb', fg: '#1b3352', symbol: '🏔' },
  { id: 'val', label: 'Val', bg: '#00599c', fg: '#dde8fb', symbol: '🌊' },
  { id: 'slusalke', label: 'Slušalke', bg: '#22303f', fg: '#dde8fb', symbol: '🎧' },
  { id: 'strela', label: 'Strela', bg: '#fff1bf', fg: '#b80f2f', symbol: '⚡' },
  { id: 'detelja', label: 'Detelja', bg: '#d6f0de', fg: '#0b4f52', symbol: '🍀' },
];
export const avatarPreset = (id: string) => AVATAR_PRESETS.find((p) => p.id === id);

/** Largest accepted size of an uploaded picture (characters of the data URL, about 150 kB of image data). */
export const AVATAR_MAX_DATA_URL = 200_000;

/** An avatar is valid when the preset exists or the upload is a small image data URL. */
export function isValidAvatar(a: PersonAvatar | undefined): boolean {
  if (!a) return true;
  if (a.kind === 'preset') return !!avatarPreset(a.id);
  return /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(a.dataUrl) && a.dataUrl.length <= AVATAR_MAX_DATA_URL;
}

export const PREFERRED_CONTACT_LABELS = { phone: 'Telefon', email: 'E-pošta', both: 'Telefon ali e-pošta' } as const;

/** Phone numbers as typed: digits, spaces, dashes, slash, optional leading plus. */
export const isValidPhone = (t: string) => /^\+?[\d\s/-]{6,20}$/.test(t.trim());
