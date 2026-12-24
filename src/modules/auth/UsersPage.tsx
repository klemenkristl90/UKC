// Admin: people and accounts. Approvals, invitations, roles, employment data, deactivation, list import.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import qrcode from 'qrcode-generator';
import { useSession } from '@/auth/session';
import { Avatar } from '@/ui/Avatar';
import { ShareButton } from '@/ui/ShareButton';
import { REMOTE, useTable } from '@/data/db';
import { api, ApiError } from '@/data/remote';
import {
  CATEGORIES, CATEGORY_LABELS, defaultRole, isLastSuperadmin, parsePeopleImport, ROLE_LABELS, statusLabel, validatePerson, type FieldErrors,
} from '@/domain/accounts';
import { ALL_ROLES, ASSIGNABLE_ROLES, normalizeRoles } from '@/domain/permissions';
import type { Person, PersonCategory, Role, UnitId, UserAccount } from '@/domain/types';
import {
  approveRegistration, AUDIT_LABELS, deactivate, importPeople, invitePerson, reactivate, rejectRegistration, saveAdminEdit, decideOpening,
} from './actions';
import { EMPTY_DRAFT, PersonFields, type PersonDraft } from './PersonFields';
import { Checks, DemoNote, Dialog, Field, UnitChecks, useToast } from './ui';

interface Row { person: Person; account: UserAccount }
type StatusFilter = '' | UserAccount['status'];

/** A list re-flows after a decision, so a second click of a double click would land on the next person's button. */
let lastDecision = 0;
const once = (run: () => void) => { const now = Date.now(); if (now - lastDecision < 800) return; lastDecision = now; run(); };

const ROLE_HINTS: Record<Role, string> = {
  superadmin: 'Vse: urnik, nastavitve, uporabniki, objava',
  unit_editor: 'Ureja urnik svoje enote, vidi želje oseb te enote (ni več na voljo za nove)',
  head: 'Vpogled v želje, urnike in statistiko; ne ureja ničesar',
  employee: 'Svoje želje, urnik, menjave, bolniška, statistika, profil kroženja',
  rotating: 'Kot zaposleni',
};
const statusClass = (a: UserAccount) => (a.status === 'active' ? 'ok' : a.status === 'disabled' ? 'off' : 'wait');
const dateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function UsersPage() {
  const { person: me, can } = useSession();
  const persons = useTable('persons');
  const accounts = useTable('accounts');
  const auditLog = useTable('audit');
  const units = useTable('units');
  const [toast, showToast] = useToast();
  const myAccountId = useTable('accounts').find((a) => a.personId === me?.id)?.id;
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [role, setRole] = useState<Role | ''>('');
  const [category, setCategory] = useState<PersonCategory | ''>('');
  const [unit, setUnit] = useState<UnitId | ''>('');
  const [editing, setEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'invite' | 'import' | 'qr' | null>(null);
  const [linkFor, setLinkFor] = useState<{ id: string; name: string } | null>(null);
  const [tempFor, setTempFor] = useState<{ id: string; name: string } | null>(null);

  const rows = useMemo<Row[]>(() => {
    const byId = new Map(persons.map((p) => [p.id, p]));
    return accounts.flatMap((account) => {
      const person = byId.get(account.personId);
      return person ? [{ person, account }] : [];
    }).sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'sl', { numeric: true }));
  }, [persons, accounts]);

  if (!me || !can('users.manage')) return <section><h2>Uporabniki</h2><p>Ta stran je na voljo samo adminu urnika.</p></section>;

  const pending = rows.filter((r) => r.account.status === 'pending_approval');
  const q = query.trim().toLowerCase();
  const filtered = rows.filter(({ person, account }) =>
    (!q || `${person.displayName} ${person.firstName} ${person.lastName} ${account.email}`.toLowerCase().includes(q))
    && (!status || account.status === status)
    && (!role || account.roles.includes(role))
    && (!category || (person.category === category && person.rostered !== false))
    && (!unit || person.units.includes(unit)));
  const count = (s: UserAccount['status']) => rows.filter((r) => r.account.status === s).length;
  const filtersOn = !!(q || status || role || category || unit);
  const editingRow = rows.find((r) => r.account.id === editing);
  const userAudit = auditLog.filter((a) => a.action.startsWith('user.')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  const nameOf = (id: string) => persons.find((p) => p.id === id)?.displayName ?? id;

  return (
    <section>
      <div className="row auth-head">
        <h2>Uporabniki</h2>
        <div className="row">
          <button className="pri" onClick={() => setDialog('invite')}>{REMOTE ? 'Dodaj uporabnika' : 'Povabi osebo'}</button>
          <button onClick={() => setDialog('qr')}>QR vabilo</button>
          <button onClick={() => setDialog('import')}>Uvozi seznam</button>
        </div>
      </div>
      <p className="note">
        Aktivni: {count('active')}, čakajo na odobritev: {count('pending_approval')}, povabljeni: {count('invited')}, onemogočeni: {count('disabled')}.
      </p>

      <OpeningQueue meId={me.id} onDone={showToast} />

      {pending.length > 0 && (
        <div className="auth-pending" aria-labelledby="auth-pending-h">
          <h3 id="auth-pending-h">Čakajo na odobritev <span className="badge red">{pending.length}</span></h3>
          <ul className="auth-list">
            {pending.map(({ person, account }) => (
              <li key={account.id}>
                <div>
                  <b>{person.displayName}</b> <span className="note">{account.email}</span>
                  <div className="note">
                    {CATEGORY_LABELS[person.category]}, {person.employmentPct} %, enote: {person.units.join(', ') || 'brez'}. Oddano {dateTime(account.createdAt)}.
                  </div>
                </div>
                <div className="row">
                  <button className="pri" onClick={() => once(() => { approveRegistration(me.id, account); showToast(`${person.displayName}: registracija odobrena.`); })}>Odobri</button>
                  <button onClick={() => setEditing(account.id)}>Preglej</button>
                  <button onClick={() => once(() => { rejectRegistration(me.id, account); showToast(`${person.displayName}: registracija zavrnjena.`); })}>Zavrni</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="auth-filters" role="search" aria-label="Filter oseb">
        <Field label="Iskanje">
          {(p) => <input {...p} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ime ali e-naslov" />}
        </Field>
        <Field label="Stanje računa">
          {(p) => (
            <select {...p} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
              <option value="">Vsa</option>
              <option value="active">Aktivni</option>
              <option value="pending_approval">Čakajo na odobritev</option>
              <option value="invited">Povabljeni</option>
              <option value="disabled">Onemogočeni</option>
            </select>
          )}
        </Field>
        <Field label="Vloga">
          {(p) => (
            <select {...p} value={role} onChange={(e) => setRole(e.target.value as Role | '')}>
              <option value="">Vse</option>
              {ALL_ROLES.filter((r) => r !== 'rotating').map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          )}
        </Field>
        <Field label="Kategorija">
          {(p) => (
            <select {...p} value={category} onChange={(e) => setCategory(e.target.value as PersonCategory | '')}>
              <option value="">Vse</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          )}
        </Field>
        <Field label="Enota">
          {(p) => (
            <select {...p} value={unit} onChange={(e) => setUnit(e.target.value as UnitId | '')}>
              <option value="">Vse</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </Field>
      </div>
      <div className="row auth-count" aria-live="polite">
        <span className="note">Prikazanih {filtered.length} od {rows.length}.</span>
        {filtersOn && <button className="small" onClick={() => { setQuery(''); setStatus(''); setRole(''); setCategory(''); setUnit(''); }}>Počisti filtre</button>}
      </div>

      <table className="plain auth-users">
        <thead>
          <tr>
            <th scope="col">Oseba</th><th scope="col">Kategorija</th><th scope="col">Delež</th><th scope="col">Enote</th>
            <th scope="col">Vloge</th><th scope="col">Stanje</th><th scope="col"><span className="auth-sr">Dejanja</span></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(({ person, account }) => (
            <tr key={account.id} className={account.status === 'disabled' ? 'auth-off' : ''}>
              <th scope="row">
                <div className="auth-person">
                  <Avatar person={person} size={40} />
                  <div>
                    {person.displayName}{person.id === me.id && <span className="note"> (jaz)</span>}
                    <div className="note auth-mail">{account.email}</div>
                  </div>
                </div>
              </th>
              <td data-label="Kategorija">{person.rostered === false ? 'Ni v razporedu' : CATEGORY_LABELS[person.category]}</td>
              <td data-label="Delež">{person.employmentPct} %</td>
              <td data-label="Enote">{person.units.join(', ') || 'brez'}</td>
              <td data-label="Vloge">
                {account.roles.map((r) => ROLE_LABELS[r] + (r === 'unit_editor' && account.editorOf.length ? ` (${account.editorOf.join(', ')})` : '')).join(', ') || 'brez'}
              </td>
              <td data-label="Stanje"><span className={`auth-status ${statusClass(account)}`}>{statusLabel(account)}</span></td>
              <td className="auth-actions">
                <button className="small" onClick={() => setEditing(account.id)} aria-label={`Uredi: ${person.displayName}`}>Uredi</button>
                {REMOTE && account.status !== 'disabled' && account.status !== 'pending_approval' && <button className="small" onClick={() => setLinkFor({ id: account.id, name: person.displayName })} aria-label={`Povezava za geslo: ${person.displayName}`}>Povezava za geslo</button>}
                {REMOTE && account.id !== myAccountId && (account.status === 'active' || account.status === 'invited') && <button className="small" onClick={() => setTempFor({ id: account.id, name: person.displayName })} aria-label={`Začasno geslo: ${person.displayName}`}>Začasno geslo</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length === 0 && <p className="placeholder">Noben račun ne ustreza filtrom.</p>}

      <h3>Zadnje spremembe</h3>
      {userAudit.length === 0
        ? <p className="note">Še ni sprememb. Vsaka odobritev, sprememba vlog in deaktivacija se zapiše sem.</p>
        : (
          <ul className="auth-audit">
            {userAudit.map((a) => (
              <li key={a.id}>
                <span className="note">{dateTime(a.at)}</span>
                <span><b>{AUDIT_LABELS[a.action] ?? a.action}.</b> {a.detail} <span className="note">({nameOf(a.actorId)})</span></span>
              </li>
            ))}
          </ul>
        )}

      {editingRow && <EditDialog key={editingRow.account.id} row={editingRow} me={me} rows={rows} onClose={() => setEditing(null)} onDone={(t) => { setEditing(null); showToast(t); }} />}
      {dialog === 'invite' && <InviteDialog me={me} emails={accounts.map((a) => a.email)} onClose={() => setDialog(null)} onDone={(t, created) => { setDialog(null); showToast(t); if (REMOTE && created) setTempFor(created); }} />}
      {tempFor && <TempPasswordDialog account={tempFor} onClose={() => setTempFor(null)} />}
      {linkFor && <PasswordLinkDialog account={linkFor} onClose={() => setLinkFor(null)} />}
      {dialog === 'qr' && <QrInviteDialog onClose={() => setDialog(null)} />}
      {dialog === 'import' && <ImportDialog me={me} emails={accounts.map((a) => a.email)} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); showToast(t); }} />}
      {toast}
    </section>
  );
}

function RoleChecks({ roles, editorOf, onChange, lockSuperadmin }: {
  roles: Role[]; editorOf: UnitId[]; onChange: (roles: Role[], editorOf: UnitId[]) => void; lockSuperadmin?: string;
}) {
  return (
    <>
      <Checks
        legend="Vloge"
        options={ALL_ROLES.filter((r) => ASSIGNABLE_ROLES.includes(r) || roles.includes(r)).map((r) => ({ id: r, label: `${ROLE_LABELS[r]}: ${ROLE_HINTS[r].toLowerCase()}`, disabled: r === 'superadmin' && !!lockSuperadmin }))}
        value={roles} onChange={(next) => onChange(next, editorOf)}
      />
      {lockSuperadmin && <p className="note">{lockSuperadmin}</p>}
      {roles.includes('unit_editor') && (
        <UnitChecks
          legend="Ureja urnik enot" value={editorOf} onChange={(next) => onChange(roles, next)}
          error={editorOf.length ? undefined : 'Urejevalec enote potrebuje vsaj eno enoto.'}
        />
      )}
    </>
  );
}

function EditDialog({ row, me, rows, onClose, onDone }: { row: Row; me: Person; rows: Row[]; onClose: () => void; onDone: (toast: string) => void }) {
  const { person, account } = row;
  const [draft, setDraft] = useState<PersonDraft>({
    firstName: person.firstName, lastName: person.lastName, email: person.email,
    category: person.category, employmentPct: person.employmentPct, units: person.units,
  });
  const [independent, setIndependent] = useState(person.independent);
  const [openMonth, setOpenMonth] = useState(person.openingBalance?.month ?? '');
  const [openLeave, setOpenLeave] = useState(String(person.openingBalance?.leaveDays ?? ''));
  const [openHours, setOpenHours] = useState(String(person.openingBalance?.hours ?? ''));
  const [quota, setQuota] = useState(String(person.annualLeaveDays ?? ''));
  const [alloc, setAlloc] = useState(String(person.leaveAllocated2027 ?? ''));
  const [leaveError, setLeaveError] = useState('');
  const [carry, setCarry] = useState(String(person.leaveCarryOver2026 ?? ''));
  const [mentorId, setMentorId] = useState(person.mentorId ?? '');
  const [roles, setRoles] = useState<Role[]>(normalizeRoles(account.roles, account.editorOf).roles);
  const [editorOf, setEditorOf] = useState<UnitId[]>(account.editorOf);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmOff, setConfirmOff] = useState(false);

  const isMe = person.id === me.id;
  const lastAdmin = isLastSuperadmin(rows.map((r) => r.account), account.id);
  const lockSuperadmin = isMe ? 'Svoje vloge admina si ne moreš odvzeti sam(a).' : lastAdmin ? 'To je edini aktivni admin; vloge ni mogoče odvzeti.' : undefined;
  const mentors = rows.filter((r) => r.person.id !== person.id && r.person.category === 'specialist' && r.person.active && r.person.rostered !== false);
  const editorMissingUnits = roles.includes('unit_editor') && editorOf.length === 0;

  const save = (e: FormEvent) => {
    e.preventDefault();
    const errs = validatePerson(draft, rows.map((r) => r.account.email), { ignoreEmail: account.email });
    setErrors(errs);
    const optDays = (v: string, _hi: number) => (v.trim() === '' ? undefined : Number(v.trim().replace(',', '.')));
    const a = optDays(alloc, 60), c = optDays(carry, 90);
    if ((a !== undefined && (!Number.isFinite(a) || a < 0 || a > 60)) || (c !== undefined && (!Number.isFinite(c) || c < 0 || c > 90))) {
      setLeaveError('Dodeljen dopust je od 0 do 60 dni, ostanek iz 2026 od 0 do 90 dni.');
      return;
    }
    setLeaveError('');
    if (Object.keys(errs).length || editorMissingUnits || roles.length === 0) return;
    saveAdminEdit(me.id, row, {
      ...person, firstName: draft.firstName.trim(), lastName: draft.lastName.trim(), email: draft.email,
      category: draft.category as PersonCategory, employmentPct: draft.employmentPct, units: draft.units,
      independent, mentorId: mentorId || undefined,
      leaveAllocated2027: a, leaveCarryOver2026: c,
      annualLeaveDays: quota.trim() !== '' && Number.isFinite(Number(quota)) ? Number(quota) : undefined,
      openingBalance: openMonth && openLeave.trim() !== '' && openHours.trim() !== '' && Number.isFinite(Number(openLeave)) && Number.isFinite(Number(openHours.replace(',', '.')))
        ? { month: openMonth, leaveDays: Number(openLeave), hours: Number(openHours.replace(',', '.')) } : undefined,
    }, roles, editorOf);
    onDone(`${draft.firstName} ${draft.lastName}: spremembe so shranjene.`);
  };

  return (
    <Dialog title={`Uredi: ${person.displayName}`} onClose={onClose}>
      <p className="note">Stanje računa: <span className={`auth-status ${statusClass(account)}`}>{statusLabel(account)}</span></p>
      <form onSubmit={save} noValidate>
        <PersonFields value={draft} onChange={setDraft} errors={errors} />
        <fieldset className="auth-fieldset">
          <legend>Dopust in ure (začetno stanje)</legend>
          <p className="note">Stanje na začetku izbranega meseca; aplikacija nato prišteva objavljene urnike do danes. Prazno = od 1. 1. s polno kvoto in 0 h. Če vneseš »dodeljen v 2027« in/ali »ostalo iz 2026«, je razpoložljivo = dodeljeno + ostalo, porabi pa se najprej ostanek iz 2026.</p>
          {leaveError && <p className="auth-error" role="alert">{leaveError}</p>}
          <div className="auth-grid2">
            <label>Letna kvota dopusta (dni)<input type="number" min={0} max={60} value={quota} onChange={(e) => setQuota(e.target.value)} /></label>
            <label>Dodeljen dopust v 2027 (dni)<input type="number" min={0} max={60} step="0.5" value={alloc} onChange={(e) => setAlloc(e.target.value)} /></label>
            <label>Ostalo iz 2026 (dni)<input type="number" min={0} max={90} step="0.5" value={carry} onChange={(e) => setCarry(e.target.value)} /></label>
            <label>Začetni mesec<input type="month" value={openMonth} onChange={(e) => setOpenMonth(e.target.value)} /></label>
            <label>Ostanek dopusta (dni)<input type="number" min={-30} max={90} value={openLeave} onChange={(e) => setOpenLeave(e.target.value)} /></label>
            <label>Saldo ur (h)<input type="text" inputMode="decimal" value={openHours} onChange={(e) => setOpenHours(e.target.value)} /></label>
          </div>
        </fieldset>
        <div className="auth-grid2">
          <Field label="Samostojnost">
            {(p) => (
              <select {...p} value={independent ? '1' : '0'} onChange={(e) => setIndependent(e.target.value === '1')}>
                <option value="1">Dela samostojno</option>
                <option value="0">Dela z nadzorom</option>
              </select>
            )}
          </Field>
          <Field label="Mentor">
            {(p) => (
              <select {...p} value={mentorId} onChange={(e) => setMentorId(e.target.value)}>
                <option value="">Brez mentorja</option>
                {mentors.map((m) => <option key={m.person.id} value={m.person.id}>{m.person.displayName}</option>)}
              </select>
            )}
          </Field>
        </div>
        <RoleChecks roles={roles} editorOf={editorOf} lockSuperadmin={lockSuperadmin} onChange={(r, e) => { setRoles(r); setEditorOf(e); }} />
        {roles.length === 0 && <p className="auth-error" role="alert">Izberi vsaj eno vlogo.</p>}
        <div className="row auth-dialog-foot">
          <button className="pri" type="submit">Shrani</button>
          <button type="button" onClick={onClose}>Prekliči</button>
        </div>
      </form>

      <div className="auth-danger">
        <h4>Račun</h4>
        {account.status === 'pending_approval' && (
          <div className="row">
            <button onClick={() => { approveRegistration(me.id, account); onDone(`${person.displayName}: registracija odobrena.`); }}>Odobri registracijo</button>
            <button onClick={() => { rejectRegistration(me.id, account); onDone(`${person.displayName}: registracija zavrnjena.`); }}>Zavrni</button>
          </div>
        )}
        {account.status === 'disabled' && (
          <button onClick={() => { reactivate(me.id, account); onDone(`${person.displayName}: račun je spet aktiven.`); }}>Ponovno aktiviraj</button>
        )}
        {(account.status === 'active' || account.status === 'invited') && (
          isMe || lastAdmin
            ? <p className="note">{isMe ? 'Svojega računa ne moreš deaktivirati.' : 'Edinega aktivnega admina ni mogoče deaktivirati.'}</p>
            : confirmOff
              ? (
                <div role="alertdialog" aria-label="Potrditev deaktivacije">
                  <p>
                    {account.status === 'invited'
                      ? 'Povabilo bo preklicano.'
                      : 'Oseba se ne bo mogla več prijaviti in ne bo več v izboru za nove urnike. Obstoječi vpisi v urnikih ostanejo.'}
                  </p>
                  <div className="row">
                    <button className="pri" onClick={() => { deactivate(me.id, account); onDone(`${person.displayName}: ${account.status === 'invited' ? 'povabilo preklicano' : 'račun deaktiviran'}.`); }}>
                      {account.status === 'invited' ? 'Da, prekliči povabilo' : 'Da, deaktiviraj'}
                    </button>
                    <button onClick={() => setConfirmOff(false)}>Ne</button>
                  </div>
                </div>
              )
              : <button onClick={() => setConfirmOff(true)}>{account.status === 'invited' ? 'Prekliči povabilo' : 'Deaktiviraj račun'}</button>
        )}
      </div>
    </Dialog>
  );
}

function InviteDialog({ me, emails, onClose, onDone }: { me: Person; emails: string[]; onClose: () => void; onDone: (toast: string, created?: { id: string; name: string }) => void }) {
  const [draft, setDraft] = useState<PersonDraft>(EMPTY_DRAFT);
  const [roles, setRoles] = useState<Role[] | null>(null); // null = follow the category default
  const [editorOf, setEditorOf] = useState<UnitId[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const effectiveRoles = roles ?? (draft.category ? [defaultRole(draft.category)] : ['employee' as Role]);
  const editorMissingUnits = effectiveRoles.includes('unit_editor') && editorOf.length === 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validatePerson(draft, emails, { requireUnits: true });
    setErrors(errs);
    if (Object.keys(errs).length || editorMissingUnits || effectiveRoles.length === 0) return;
    const account = invitePerson(me.id, { ...draft, category: draft.category as PersonCategory }, effectiveRoles, editorOf);
    onDone(REMOTE ? `Račun za ${account.email} je ustvarjen.` : `Povabilo za ${account.email} je pripravljeno.`, { id: account.id, name: `${draft.firstName} ${draft.lastName}`.trim() });
  };
  return (
    <Dialog title={REMOTE ? 'Dodaj uporabnika' : 'Povabi osebo'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <PersonFields value={draft} onChange={setDraft} errors={errors} />
        <RoleChecks roles={effectiveRoles} editorOf={editorOf} onChange={(r, e) => { setRoles(r); setEditorOf(e); }} />
        {effectiveRoles.length === 0 && <p className="auth-error" role="alert">Izberi vsaj eno vlogo.</p>}
        {REMOTE
          ? <p className="note">E-pošta se ne pošlje. V naslednjem koraku dobiš začasno geslo, ki ga predaš osebi. Ob prvi prijavi si mora izbrati svoje geslo.</p>
          : <DemoNote>E-pošta se ne pošlje. Račun dobi stanje »Povabljen«; povabljeni ga aktivira s prvo prijavo.</DemoNote>}
        <div className="row auth-dialog-foot">
          <button className="pri" type="submit">{REMOTE ? 'Ustvari račun' : 'Pošlji povabilo'}</button>
          <button type="button" onClick={onClose}>Prekliči</button>
        </div>
      </form>
    </Dialog>
  );
}

const IMPORT_EXAMPLE = [
  'ime\tpriimek\te-naslov\tkategorija\t%',
  'Uvoz\t01\tuvoz01@demo.invalid\tspecialist\t100',
  'Uvoz\t02\tuvoz02@demo.invalid\tspecializant\t80',
  'Uvoz\t03\tuvoz03@demo.invalid\tkrožeči specializant\t',
  'Uvoz\t04\tni-naslov\tsekundarij\t50',
  'Uvoz\t05\tuvoz02@demo.invalid\tvratar\t120',
].join('\n');

function ImportDialog({ me, emails, onClose, onDone }: { me: Person; emails: string[]; onClose: () => void; onDone: (toast: string) => void }) {
  const [text, setText] = useState('');
  const result = useMemo(() => parsePeopleImport(text, emails), [text, emails]);
  const delimiterName = result.delimiter === '\t' ? 'tabulator' : result.delimiter === ';' ? 'podpičje' : 'vejica';
  const confirm = () => {
    const n = importPeople(me.id, result.valid);
    onDone(`Uvoženo: ${n}. Računi imajo stanje »Povabljen«.`);
  };
  return (
    <Dialog title="Uvoz seznama oseb" onClose={onClose} wide>
      <p className="note">
        Prilepi vrstice iz Excela ali CSV. Stolpci: ime, priimek, e-naslov, kategorija, % zaposlitve. Vrstica z naslovi stolpcev je neobvezna.
      </p>
      <Field label="Seznam (CSV ali TSV)">
        {(p) => <textarea {...p} className="auth-paste" rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder={'ime\tpriimek\te-naslov\tkategorija\t%'} />}
      </Field>
      <div className="row">
        <button type="button" className="small" onClick={() => setText(IMPORT_EXAMPLE)}>Vstavi primer</button>
        {text && <button type="button" className="small" onClick={() => setText('')}>Počisti</button>}
      </div>

      {result.rows.length > 0 && (
        <>
          <h4 aria-live="polite">
            Predogled: {result.valid.length} za uvoz
            {result.errorCount > 0 && <span className="red">, {result.errorCount} z napako</span>}
          </h4>
          <p className="note">Ločilo: {delimiterName}. {result.hasHeader ? 'Prva vrstica so naslovi stolpcev.' : 'Brez vrstice z naslovi.'} Vrstice z napako se ne uvozijo.</p>
          <div className="auth-preview">
            <table className="plain">
              <thead>
                <tr><th scope="col">Vrstica</th><th scope="col">Ime in priimek</th><th scope="col">E-naslov</th><th scope="col">Kategorija</th><th scope="col">%</th><th scope="col">Stanje</th></tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.line} className={r.errors.length ? 'auth-bad' : ''}>
                    <td>{r.line}</td>
                    <td>{`${r.firstName} ${r.lastName}`.trim() || '–'}</td>
                    <td>{r.email || '–'}</td>
                    <td>{r.category ? CATEGORY_LABELS[r.category] : r.categoryText || '–'}</td>
                    <td>{r.employmentPct}</td>
                    <td>
                      {r.errors.length
                        ? <><b className="red">Napaka.</b> {r.errors.join(' ')}</>
                        : <><b className="ok">V redu.</b> {r.warnings.join(' ')}</>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <DemoNote>Uvožene osebe dobijo račun s stanjem »Povabljen«, privzeto vlogo po kategoriji in privzeto enoto (pripravniki: Pripravniki, ostali: EzB). Enote in vloge popraviš z gumbom Uredi.</DemoNote>
      <div className="row auth-dialog-foot">
        <button className="pri" disabled={result.valid.length === 0} onClick={confirm}>
          {result.valid.length ? `Uvozi veljavne vrstice (${result.valid.length})` : 'Uvozi'}
        </button>
        <button type="button" onClick={onClose}>Prekliči</button>
      </div>
    </Dialog>
  );
}

/** QR code that opens the registration form. Generated in the browser; no outside service is called. */
function QrInviteDialog({ onClose }: { onClose: () => void }) {
  const link = `${location.origin}${location.pathname}#registracija`;
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  }, [link]);
  const print = () => {
    document.body.classList.add('print-qr');
    window.addEventListener('afterprint', () => document.body.classList.remove('print-qr'), { once: true });
    window.print();
  };
  return (
    <Dialog title="QR vabilo k registraciji" onClose={onClose}>
      <div className="qr-box">
        <div role="img" aria-label="QR koda s povezavo do registracije" dangerouslySetInnerHTML={{ __html: svg }} />
        <b>Urnik UC: registracija</b>
        <span className="qr-link">{link}</span>
      </div>
      <p className="note">Kdor skenira kodo, pride na obrazec za registracijo. Račun začne veljati šele, ko ga tukaj odobriš, zato koda sama nikomur ne odpre dostopa.</p>
      <div className="row auth-dialog-foot">
        <button type="button" className="pri" onClick={print}>Natisni</button>
        <ShareButton route="registracija" text="Vabilo v Urnik UC. Registriraj se na povezavi, administrator nato potrdi račun." />
        <button type="button" onClick={onClose}>Zapri</button>
      </div>
    </Dialog>
  );
}

/** A password the administrator hands over; the person must replace it at the first sign-in. Shown only once. */
function TempPasswordDialog({ account, onClose }: { account: { id: string; name: string }; onClose: () => void }) {
  const [made, setMade] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const make = async () => {
    if (busy) return;
    setBusy(true); setError('');
    // A new account travels to the server a moment after it is created: one retry covers that.
    for (let i = 0; i < 4; i += 1) {
      try { setMade(await api<{ email: string; password: string }>('/temp-password', { accountId: account.id })); break; }
      catch (e) {
        if (e instanceof ApiError && e.status === 404 && i < 3) { await new Promise((r) => setTimeout(r, 700)); continue; }
        setError(e instanceof ApiError ? e.message : 'Začasnega gesla ni bilo mogoče ustvariti.'); break;
      }
    }
    setBusy(false);
  };
  const text = made ? `Urnik UC\n${location.origin}${location.pathname}\nE-pošta: ${made.email}\nZačasno geslo: ${made.password}\nOb prvi prijavi si izbereš svoje geslo.` : '';
  const copy = () => { void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false)); };
  return (
    <Dialog title={`Začasno geslo: ${account.name}`} onClose={onClose}>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!made && (
        <>
          <p>Oseba se prijavi z e-pošto in začasnim geslom. Aplikacija ji ne odpre ničesar, dokler si ne izbere svojega gesla.</p>
          <p className="note">Če ima oseba že geslo, ga začasno geslo zamenja in jo odjavi z vseh naprav. Dejanje je zapisano v dnevniku.</p>
        </>
      )}
      {made && (
        <div role="status">
          <p>Predaj osebi po poti, ki ji zaupaš. Geslo je prikazano samo zdaj.</p>
          <dl className="auth-temp">
            <dt>E-pošta</dt><dd data-testid="temp-email">{made.email}</dd>
            <dt>Začasno geslo</dt><dd><code data-testid="temp-password">{made.password}</code></dd>
          </dl>
        </div>
      )}
      <div className="row auth-dialog-foot">
        {!made && <button type="button" className="pri" disabled={busy} onClick={() => { void make(); }}>{busy ? 'Pripravljam …' : 'Ustvari začasno geslo'}</button>}
        {made && <button type="button" className="pri" onClick={copy}>{copied ? 'Kopirano ✓' : 'Kopiraj podatke za prijavo'}</button>}
        <button type="button" onClick={onClose}>Zapri</button>
      </div>
    </Dialog>
  );
}

/** One-time link with which the person sets a (new) password. There is no e-mail service: the admin hands it over. */
function PasswordLinkDialog({ account, onClose }: { account: { id: string; name: string }; onClose: () => void }) {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    api<{ token: string }>('/reset-link', { accountId: account.id })
      .then((r) => { if (alive) setLink(`${location.origin}${location.pathname}?reset=${r.token}`); })
      .catch((e) => { if (alive) setError(e instanceof ApiError ? e.message : 'Povezave ni bilo mogoče ustvariti.'); });
    return () => { alive = false; };
  }, [account.id]);
  const copy = () => { void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false)); };
  return (
    <Dialog title={`Povezava za geslo: ${account.name}`} onClose={onClose}>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!link && !error && <p className="note" role="status">Pripravljam povezavo …</p>}
      {link && (
        <>
          <p>Povezavo pošlji osebi po poti, ki ji zaupaš. Z njo si nastavi geslo. Velja 24 ur in samo enkrat.</p>
          <p className="qr-link" data-testid="reset-link">{link}</p>
          <p className="note">Povabljena oseba postane aktivna, ko si nastavi geslo. Ustvarjanje povezave je zapisano v dnevniku.</p>
        </>
      )}
      <div className="row auth-dialog-foot">
        {link && <button type="button" className="pri" onClick={copy}>{copied ? 'Kopirano ✓' : 'Kopiraj povezavo'}</button>}
        <button type="button" onClick={onClose}>Zapri</button>
      </div>
    </Dialog>
  );
}

/** Opening balances people entered themselves, waiting for the administrator. */
function OpeningQueue({ meId, onDone }: { meId: string; onDone: (t: string) => void }) {
  const persons = useTable('persons');
  const waiting = persons.filter((p) => p.openingProposal && !p.openingProposal.rejected);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  if (!waiting.length) return null;
  return (
    <div className="auth-pending" aria-labelledby="open-queue-h">
      <h3 id="open-queue-h">Začetna stanja čakajo na potrditev <span className="badge red">{waiting.length}</span></h3>
      <ul className="auth-list">
        {waiting.map((p) => (
          <li key={p.id}>
            <div>
              <b>{p.displayName}</b>
              <div className="note">Na dan 1. 1. 2027: {p.openingProposal!.leaveDays} dni dopusta, {p.openingProposal!.hours > 0 ? '+' : ''}{String(p.openingProposal!.hours).replace('.', ',')} h.
                {p.openingBalance ? ` Zdaj velja: ${p.openingBalance.leaveDays} dni, ${String(p.openingBalance.hours).replace('.', ',')} h.` : ' Zdaj ni vnesenega stanja.'}</div>
              <input className="small" aria-label={`Razlog zavrnitve: ${p.displayName}`} placeholder="Razlog (obvezen, če zavrneš)" value={reasons[p.id] ?? ''} onChange={(e) => setReasons({ ...reasons, [p.id]: e.target.value })} />
            </div>
            <div className="row">
              <button className="pri" disabled={p.id === meId} title={p.id === meId ? 'Svojega stanja ne moreš potrditi sam(a).' : undefined} onClick={() => { decideOpening(meId, p, true); onDone(`${p.displayName}: začetno stanje potrjeno.`); }}>Potrdi stanje</button>
              <button disabled={p.id === meId || (reasons[p.id] ?? '').trim().length < 3} title="Za zavrnitev napiši razlog." onClick={() => { decideOpening(meId, p, false, reasons[p.id] ?? ''); onDone(`${p.displayName}: začetno stanje zavrnjeno.`); }}>Zavrni stanje</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
