// My profile: contact data and notification settings are mine to edit; employment and roles belong to the admin.
import { PushPanel } from '@/ui/PushPanel';
import { api } from '@/data/remote';
import { REMOTE } from '@/data/db';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import {
  AVATAR_PRESETS, CATEGORY_LABELS, isRotatingCategory, isValidPhone, ROLE_LABELS, validatePerson, type FieldErrors,
} from '@/domain/accounts';
import { formatDate } from '@/domain/dates';
import {
  channelEnabled, effectivePrefs, NOTIFICATION_CHANNELS, NOTIFICATION_EVENTS, type NotificationChannel, type NotificationEvent, type NotificationPrefs,
} from '@/domain/notificationPrefs';
import type { Person, PersonAvatar } from '@/domain/types';
import { Avatar } from '@/ui/Avatar';
import { saveOwnProfile, proposeOpening, setOwnOpening } from './actions';
import { AvatarCropDialog } from './AvatarCropDialog';
import { readPicture } from './avatarUpload';
import { LoginPage } from './LoginPage';
import { DemoNote, Field, useToast } from './ui';
import { PrefsPanel } from '@/ui/PrefsControls';

export function ProfilePage() {
  const { person } = useSession();
  // Signed out: the profile has nothing to show, offer the sign-in instead.
  if (!person) return <LoginPage />;
  return <Profile key={person.id} person={person} />;
}

function Profile({ person }: { person: Person }) {
  const { account, isAdmin, can, canSignOut, signOut } = useSession();
  const persons = useTable('persons');
  const accounts = useTable('accounts');
  const units = useTable('units');
  const [toast, showToast] = useToast();
  const mentor = persons.find((p) => p.id === person.mentorId);
  const showRotation = isRotatingCategory(person.category) || !!account?.roles.includes('rotating');
  const mayEditRotation = can('rotation_profile.edit', { ownerId: person.id });

  return (
    <section>
      <h2>Moj profil</h2>
      <PrefsPanel />
      {canSignOut && (
        <div className="panel row ot-between">
          <span>Prijavljen(a) kot <b>{person.displayName}</b></span>
          <button type="button" onClick={() => { signOut(); window.location.hash = ''; }}>Odjava</button>
        </div>
      )}
      <p className="note">Kontaktne podatke in obvestila urejaš sam(a). Kategorijo, delež zaposlitve, enote in vloge ureja admin urnika.</p>
      <div className="two">
        <div>
          <AvatarForm person={person} onSaved={showToast} />
          <ContactForm person={person} takenEmails={accounts.map((a) => a.email)} onSaved={showToast} />
          {showRotation && <RotationForm person={person} editable={mayEditRotation} mentorName={mentor?.displayName} onSaved={showToast} />}
          {person.rostered !== false && <OpeningForm person={person} isAdmin={isAdmin} onSaved={showToast} />}
          <NotificationForm person={person} onSaved={showToast} />
          {REMOTE && <PasswordForm onSaved={showToast} />}
          {REMOTE && <PushPanel />}
        </div>
        <aside className="panel" aria-label="Zaposlitev in vloge">
          <h3 className="auth-h3">Zaposlitev in vloge</h3>
          <dl className="auth-dl">
            <dt>Kategorija</dt><dd>{person.rostered === false ? 'Ni v razporedu' : CATEGORY_LABELS[person.category]}</dd>
            <dt>Delež zaposlitve</dt><dd>{person.employmentPct} %</dd>
            <dt>Enote</dt><dd>{person.units.map((u) => units.find((x) => x.id === u)?.name ?? u).join(', ') || 'brez'}</dd>
            <dt>Vloge</dt>
            <dd>
              <span className="auth-tags">
                {account?.roles.map((r) => <span key={r} className="badge">{ROLE_LABELS[r]}</span>)}
              </span>
              {account?.editorOf.length ? <div className="note">Ureja enote: {account.editorOf.join(', ')}</div> : null}
            </dd>
            <dt>Račun</dt><dd>{REMOTE ? 'Aktiven, prijava z e-naslovom in geslom' : 'Aktiven'}</dd>
          </dl>
          {isAdmin
            ? <p className="note">Te podatke urejaš na zavihku <a href="#uporabniki">Uporabniki</a>.</p>
            : <p className="note">Je kaj narobe? Sporoči adminu urnika, ki podatke popravi.</p>}
        </aside>
      </div>
      {toast}
    </section>
  );
}

function AvatarForm({ person, onSaved }: { person: Person; onSaved: (t: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<HTMLCanvasElement | null>(null);
  const save = (avatar: PersonAvatar | undefined, text: string) => {
    saveOwnProfile({ ...person, avatar });
    setError('');
    onSaved(text);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const res = await readPicture(file);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
    if (!res.ok) { setError(res.message); return; }
    setError('');
    setPicture(res.canvas);
  };
  const current = person.avatar;
  return (
    <section className="auth-section pf-avatar" aria-labelledby="pf-avatar-h">
      <h3 id="pf-avatar-h">Slika profila</h3>
      <div className="pf-avatar-head">
        <Avatar person={person} size={72} label="Trenutna slika profila" />
        <div>
          <b>{person.displayName}</b>
          <div><span className="status-chip"><span aria-hidden="true">{STATUS_ICON[person.category]}</span> {CATEGORY_LABELS[person.category]}</span></div>
          <div className="note">{current?.kind === 'upload' ? 'Naložena slika' : current?.kind === 'preset' ? 'Izbrana vgrajena slika' : 'Začetnici imena (brez slike)'}</div>
        </div>
      </div>
      <div className="pf-presets" role="radiogroup" aria-label="Vgrajene slike">
        {AVATAR_PRESETS.map((a) => {
          const on = current?.kind === 'preset' && current.id === a.id;
          return (
            <button key={a.id} type="button" role="radio" aria-checked={on} aria-label={a.label} title={a.label}
              className={`pf-preset ${on ? 'on' : ''}`} onClick={() => save({ kind: 'preset', id: a.id }, 'Slika je shranjena.')}>
              <Avatar person={{ displayName: person.displayName, avatar: { kind: 'preset', id: a.id } }} size={44} />
            </button>
          );
        })}
      </div>
      <div className="row">
        <input ref={fileRef} id="pf-upload" className="pf-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => upload(e.target.files?.[0])} />
        <label htmlFor="pf-upload" className="pf-upload-btn">{busy ? 'Obdelujem …' : current?.kind === 'upload' ? 'Naloži drugo sliko' : 'Naloži svojo sliko'}</label>
        {current && <button type="button" className="small" onClick={() => save(undefined, 'Slika je odstranjena.')}>Odstrani sliko</button>}
      </div>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <p className="note">Po izbiri slike jo lahko premakneš, povečaš in zavrtiš. Slika se v brskalniku pomanjša na 256 px in ostane v tvojem profilu; nikamor se ne pošilja.</p>
      {picture && <AvatarCropDialog picture={picture} onCancel={() => setPicture(null)} onSave={(dataUrl) => { setPicture(null); save({ kind: 'upload', dataUrl }, 'Slika je shranjena.'); }} />}
    </section>
  );
}

const STATUS_ICON: Record<Person['category'], string> = { specialist: '🩺', specializant: '🎓', rotating_specializant: '🔄', sekundarij: '🎓', pripravnik: '📋', guest: '🤝' };

function ContactForm({ person, takenEmails, onSaved }: { person: Person; takenEmails: string[]; onSaved: (t: string) => void }) {
  const initial = () => ({
    firstName: person.firstName, lastName: person.lastName, email: person.email, phone: person.phone ?? '',
    title: person.title ?? '', preferredContact: (person.preferredContact ?? '') as '' | NonNullable<Person['preferredContact']>, shareContact: person.shareContact !== false,
  });
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors & { phone?: string; title?: string }>({});
  const base = initial();
  const dirty = (Object.keys(base) as (keyof typeof base)[]).some((k) => form[k] !== base[k]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs: FieldErrors & { phone?: string; title?: string } = validatePerson(
      { ...form, category: person.category, employmentPct: person.employmentPct }, takenEmails, { ignoreEmail: person.email },
    );
    if (form.phone.trim() && !isValidPhone(form.phone)) errs.phone = 'Telefonska številka ni veljavna.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    saveOwnProfile({
      ...person, firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email, phone: form.phone.trim() || undefined,
      
      shareContact: form.shareContact ? undefined : false,
    });
    onSaved('Osebni podatki so shranjeni.');
  };
  return (
    <form className="auth-section" onSubmit={submit} noValidate aria-labelledby="auth-contact-h">
      <h3 id="auth-contact-h">Osebni podatki in kontakt</h3>
      <div className="auth-grid2">
        <Field label="Ime" error={errors.firstName}>
          {(p) => <input {...p} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} autoComplete="given-name" />}
        </Field>
        <Field label="Priimek" error={errors.lastName}>
          {(p) => <input {...p} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} autoComplete="family-name" />}
        </Field>
      </div>
      <div className="auth-grid2">
        <Field label="E-naslov" error={errors.email} hint={REMOTE ? 'S tem naslovom se prijavljaš. Spremeni ga administrator urnika.' : 'Na ta naslov dobiš povezavo za prijavo in obvestila.'}>
          {(p) => <input {...p} type="email" inputMode="email" value={form.email} readOnly={REMOTE} aria-readonly={REMOTE} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />}
        </Field>
        <Field label="Telefon (neobvezno)" error={errors.phone} hint="Za nujne zamenjave ob bolniški.">
          {(p) => <input {...p} type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" />}
        </Field>
      </div>
      <label className="auth-check auth-check-line pf-share">
        <input type="checkbox" checked={form.shareContact} onChange={(e) => setForm({ ...form, shareContact: e.target.checked })} />
        <span><b>Pokaži telefon in e-naslov drugim zaposlenim</b></span>
      </label>
      <p className="note pf-share-note">
        {form.shareContact
          ? <>Kolegi te v <a href="#imenik">imeniku</a> lahko pokličejo ali ti pišejo.</>
          : <>Drugi zaposleni tvojega telefona in e-naslova ne vidijo. Admin urnika ju vidi vedno.</>}
      </p>
      <div className="row">
        <button className="pri" type="submit" disabled={!dirty}>Shrani osebne podatke</button>
      </div>
    </form>
  );
}

function RotationForm({ person, editable, mentorName, onSaved }: { person: Person; editable: boolean; mentorName?: string; onSaved: (t: string) => void }) {
  const [form, setForm] = useState({ homeInstitution: person.homeInstitution ?? '', rotationFrom: person.rotationFrom ?? '', rotationTo: person.rotationTo ?? '' });
  const [error, setError] = useState('');
  const dirty = form.homeInstitution !== (person.homeInstitution ?? '') || form.rotationFrom !== (person.rotationFrom ?? '') || form.rotationTo !== (person.rotationTo ?? '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (form.rotationFrom && form.rotationTo && form.rotationTo < form.rotationFrom) { setError('Konec kroženja je pred začetkom.'); return; }
    setError('');
    db.upsert('persons', { ...person, homeInstitution: form.homeInstitution.trim() || undefined, rotationFrom: form.rotationFrom || undefined, rotationTo: form.rotationTo || undefined });
    onSaved('Podatki o kroženju so shranjeni.');
  };
  if (!editable) {
    return (
      <div className="auth-section">
        <h3>Kroženje</h3>
        <dl className="auth-dl">
          <dt>Matična ustanova</dt><dd>{person.homeInstitution || 'ni vpisana'}</dd>
          <dt>Obdobje</dt><dd>{person.rotationFrom ? `${formatDate(person.rotationFrom)} – ${person.rotationTo ? formatDate(person.rotationTo) : 'odprto'}` : 'ni vpisano'}</dd>
          <dt>Mentor</dt><dd>{mentorName ?? 'ni določen'}</dd>
        </dl>
      </div>
    );
  }
  return (
    <form className="auth-section" onSubmit={submit} noValidate aria-labelledby="auth-rot-h">
      <h3 id="auth-rot-h">Kroženje</h3>
      <Field label="Matična ustanova">
        {(p) => <input {...p} value={form.homeInstitution} onChange={(e) => setForm({ ...form, homeInstitution: e.target.value })} />}
      </Field>
      <div className="auth-grid2">
        <Field label="Kroženje od">
          {(p) => <input {...p} type="date" value={form.rotationFrom} onChange={(e) => setForm({ ...form, rotationFrom: e.target.value })} />}
        </Field>
        <Field label="Kroženje do" error={error}>
          {(p) => <input {...p} type="date" value={form.rotationTo} onChange={(e) => setForm({ ...form, rotationTo: e.target.value })} />}
        </Field>
      </div>
      <p className="note">Mentor: <b>{mentorName ?? 'ni določen'}</b> (določi ga admin).</p>
      <div className="row"><button className="pri" type="submit" disabled={!dirty}>Shrani kroženje</button></div>
    </form>
  );
}

function NotificationForm({ person, onSaved }: { person: Person; onSaved: (t: string) => void }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => effectivePrefs(person.notificationPrefs));
  const [dirty, setDirty] = useState(false);
  // Another tab or a demo reset changed the stored value: follow it unless there are unsaved edits.
  useEffect(() => { if (!dirty) setPrefs(effectivePrefs(person.notificationPrefs)); }, [person.notificationPrefs, dirty]);
  const change = (next: NotificationPrefs) => { setPrefs(next); setDirty(true); };
  const toggle = (event: NotificationEvent, channel: NotificationChannel, on: boolean) =>
    change({ ...prefs, events: { ...prefs.events, [event]: { ...prefs.events[event], [channel]: on } } });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    db.upsert('persons', { ...person, notificationPrefs: prefs });
    setDirty(false);
    onSaved('Nastavitve obvestil so shranjene.');
  };
  return (
    <form className="auth-section" onSubmit={submit} aria-labelledby="auth-notif-h">
      <h3 id="auth-notif-h">Obvestila</h3>
      <p className="note">Izberi, kako te obveščamo. Pri vsakem dogodku mora biti izbran vsaj en način, lahko tudi oba.</p>
      <table className="plain auth-notif">
        <thead>
          <tr>
            <th scope="col">Dogodek</th>
            {NOTIFICATION_CHANNELS.map((c) => <th key={c.id} scope="col">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {NOTIFICATION_EVENTS.map((ev) => (
            <tr key={ev.id}>
              <th scope="row">{ev.label}{ev.urgent && <span className="badge red auth-urgent">nujno</span>}</th>
              {NOTIFICATION_CHANNELS.map((c) => (
                <td key={c.id}>
                  <label className="auth-tick">
                    <input type="checkbox" checked={channelEnabled(prefs, ev.id, c.id)} disabled={channelEnabled(prefs, ev.id, c.id) && NOTIFICATION_CHANNELS.filter((x) => channelEnabled(prefs, ev.id, x.id)).length === 1} title={channelEnabled(prefs, ev.id, c.id) && NOTIFICATION_CHANNELS.filter((x) => channelEnabled(prefs, ev.id, x.id)).length === 1 ? 'Vsaj en način obveščanja mora ostati izbran.' : undefined} onChange={(e) => toggle(ev.id, c.id, e.target.checked)} aria-label={`${ev.label}: ${c.label}`} />
                  </label>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row"><button className="pri" type="submit" disabled={!dirty}>Shrani obvestila</button></div>
      <DemoNote>Nastavitve se shranijo; pošiljanje obvestil v demo različici ni povezano.</DemoNote>
    </form>
  );
}

/** Leave and hours on 1 January, entered by the person and confirmed by the administrator. */
function PasswordForm({ onSaved }: { onSaved: (t: string) => void }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (password !== again) return setError('Novi gesli se ne ujemata.');
    setBusy(true); setError('');
    try {
      await api('/password', { current, password });
      setCurrent(''); setPassword(''); setAgain('');
      onSaved('Geslo je spremenjeno. Druge naprave so odjavljene.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gesla ni bilo mogoče spremeniti.');
    } finally { setBusy(false); }
  };
  return (
    <form className="auth-section" onSubmit={submit} aria-labelledby="pw-h" noValidate>
      <h3 id="pw-h">Geslo</h3>
      <Field label="Trenutno geslo">{(p) => <input {...p} name="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
      <div className="auth-grid2">
        <Field label="Novo geslo" hint="Vsaj 8 znakov, vsaj ena črka in ena številka.">{(p) => <input {...p} name="pw-new" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Field label="Ponovi novo geslo">{(p) => <input {...p} name="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />}</Field>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="pri" type="submit" disabled={busy || !current || !password}>Spremeni geslo</button>
    </form>
  );
}

function OpeningForm({ person, isAdmin, onSaved }: { person: Person; isAdmin: boolean; onSaved: (t: string) => void }) {
  const proposal = person.openingProposal;
  const confirmed = person.openingBalance;
  const [leave, setLeave] = useState(String(proposal?.leaveDays ?? confirmed?.leaveDays ?? ''));
  const [hours, setHours] = useState(String(proposal?.hours ?? confirmed?.hours ?? '').replace('.', ','));
  const [quota, setQuota] = useState(String(person.annualLeaveDays ?? ''));
  const [alloc, setAlloc] = useState(String(person.leaveAllocated2027 ?? ''));
  const [carry, setCarry] = useState(String(person.leaveCarryOver2026 ?? ''));
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const l = Number(leave.trim().replace(',', '.'));
    const h = Number(hours.trim().replace(',', '.').replace('+', ''));
    if (leave.trim() === '' || !Number.isFinite(l) || l < 0 || l > 120) return setError('Vpiši število dni dopusta med 0 in 120.');
    if (hours.trim() === '' || !Number.isFinite(h) || Math.abs(h) > 2000) return setError('Vpiši ure, npr. 12,5 ali −8.');
    const q = quota.trim() === '' ? undefined : Number(quota.trim().replace(',', '.'));
    if (isAdmin && q !== undefined && (!Number.isFinite(q) || q < 0 || q > 60)) return setError('Letna kvota dopusta je lahko od 0 do 60 dni.');
    const opt = (v: string) => (v.trim() === '' ? undefined : Number(v.trim().replace(',', '.')));
    const a = opt(alloc), c = opt(carry);
    if (isAdmin && ((a !== undefined && (!Number.isFinite(a) || a < 0 || a > 60)) || (c !== undefined && (!Number.isFinite(c) || c < 0 || c > 90)))) return setError('Dodeljen dopust je od 0 do 60 dni, ostanek iz 2026 od 0 do 90 dni.');
    setError('');
    if (isAdmin) { setOwnOpening(person, l, h, q, { allocated: a, carryOver: c }); onSaved('Stanje je shranjeno.'); return; }
    proposeOpening(person, l, h);
    onSaved('Začetno stanje je oddano. Velja, ko ga potrdi administrator.');
  };
  return (
    <form className="auth-section" onSubmit={submit} aria-labelledby="open-h" noValidate>
      <h3 id="open-h">Stanje na dan 1. 1. 2027</h3>
      <p className="note">Vpiši, koliko dopusta ti je ostalo in koliko ur imaš v plusu ali minusu na začetku leta. Od tu naprej aplikacija šteje sama.{isAdmin && ' Kot admin stanje shraniš neposredno, brez potrditve.'}</p>
      {confirmed && !proposal && <p><span className="badge green">Potrjeno</span> {confirmed.leaveDays} dni dopusta, {confirmed.hours > 0 ? '+' : ''}{String(confirmed.hours).replace('.', ',')} h.</p>}
      {proposal && !proposal.rejected && <p role="status"><span className="badge amber">Čaka potrditev administratorja</span> {proposal.leaveDays} dni dopusta, {proposal.hours > 0 ? '+' : ''}{String(proposal.hours).replace('.', ',')} h. Do potrditve velja prejšnje stanje.</p>}
      {proposal?.rejected && <p className="auth-error" role="status">Ni potrjeno: {proposal.rejected} Popravi in oddaj znova.</p>}
      <div className="auth-grid2">
        <Field label="Preostali dopust (dni)">{(p) => <input {...p} name="open-leave" inputMode="decimal" value={leave} onChange={(e) => setLeave(e.target.value)} />}</Field>
        <Field label="Ure v plusu ali minusu" hint="Na primer 12,5 ali −8.">{(p) => <input {...p} name="open-hours" inputMode="text" value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
      </div>
      {isAdmin && (
        <div className="auth-grid2">
          <Field label="Dodeljen dopust v 2027 (dni)" hint="Neobvezno.">{(p) => <input {...p} name="open-alloc" inputMode="decimal" value={alloc} onChange={(e) => setAlloc(e.target.value)} />}</Field>
          <Field label="Ostalo iz 2026 (dni)" hint="Porabi se prvo. Razpoložljivo = dodeljeno + ostalo.">{(p) => <input {...p} name="open-carry" inputMode="decimal" value={carry} onChange={(e) => setCarry(e.target.value)} />}</Field>
        </div>
      )}
      {isAdmin && <Field label="Letna kvota dopusta (dni)" hint="Neobvezno; prazno = privzeta kvota.">{(p) => <input {...p} name="open-quota" inputMode="decimal" value={quota} onChange={(e) => setQuota(e.target.value)} />}</Field>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="pri" type="submit">{isAdmin ? 'Shrani stanje' : confirmed || proposal ? 'Oddaj popravek v potrditev' : 'Oddaj v potrditev'}</button>
    </form>
  );
}
