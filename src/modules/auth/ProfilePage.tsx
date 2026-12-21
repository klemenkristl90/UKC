// My profile: contact data and notification settings are mine to edit; employment and roles belong to the admin.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { db, useTable } from '@/data/db';
import {
  AVATAR_PRESETS, CATEGORY_LABELS, isRotatingCategory, isValidPhone, PREFERRED_CONTACT_LABELS, ROLE_LABELS, validatePerson, type FieldErrors,
} from '@/domain/accounts';
import { formatDate } from '@/domain/dates';
import {
  channelEnabled, effectivePrefs, NOTIFICATION_CHANNELS, NOTIFICATION_EVENTS, type NotificationChannel, type NotificationEvent, type NotificationPrefs,
} from '@/domain/notificationPrefs';
import type { Person, PersonAvatar } from '@/domain/types';
import { Avatar } from '@/ui/Avatar';
import { saveOwnProfile } from './actions';
import { prepareAvatar } from './avatarUpload';
import { LoginPage } from './LoginPage';
import { DemoNote, Field, useToast } from './ui';

export function ProfilePage() {
  const { person } = useSession();
  // Signed out: the profile has nothing to show, offer the sign-in instead.
  if (!person) return <LoginPage />;
  return <Profile key={person.id} person={person} />;
}

function Profile({ person }: { person: Person }) {
  const { account, isAdmin, can } = useSession();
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
      <p className="note">Kontaktne podatke in obvestila urejaš sam(a). Kategorijo, delež zaposlitve, enote in vloge ureja admin urnika.</p>
      <div className="two">
        <div>
          <AvatarForm person={person} onSaved={showToast} />
          <ContactForm person={person} takenEmails={accounts.map((a) => a.email)} onSaved={showToast} />
          {showRotation && <RotationForm person={person} editable={mayEditRotation} mentorName={mentor?.displayName} onSaved={showToast} />}
          <NotificationForm person={person} onSaved={showToast} />
        </div>
        <aside className="panel" aria-label="Zaposlitev in vloge">
          <h3 className="auth-h3">Zaposlitev in vloge</h3>
          <dl className="auth-dl">
            <dt>Kategorija</dt><dd>{person.rostered === false ? 'Ni v razporedu' : CATEGORY_LABELS[person.category]}</dd>
            <dt>Delež zaposlitve</dt><dd>{person.employmentPct} %</dd>
            <dt>Enote</dt><dd>{person.units.map((u) => units.find((x) => x.id === u)?.name ?? u).join(', ') || 'brez'}</dd>
            {person.rostered !== false && <><dt>Samostojnost</dt><dd>{person.independent ? 'Dela samostojno' : 'Dela z nadzorom'}</dd></>}
            {person.rostered !== false && <><dt>Mentor</dt><dd>{mentor?.displayName ?? 'ni določen'}</dd></>}
            <dt>Vloge</dt>
            <dd>
              <span className="auth-tags">
                {account?.roles.map((r) => <span key={r} className="badge">{ROLE_LABELS[r]}</span>)}
              </span>
              {account?.editorOf.length ? <div className="note">Ureja enote: {account.editorOf.join(', ')}</div> : null}
            </dd>
            <dt>Račun</dt><dd>Aktiven, prijava s povezavo na e-naslov</dd>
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
  const save = (avatar: PersonAvatar | undefined, text: string) => {
    saveOwnProfile({ ...person, avatar });
    setError('');
    onSaved(text);
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const res = await prepareAvatar(file);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
    if (!res.ok) { setError(res.message); return; }
    save({ kind: 'upload', dataUrl: res.dataUrl }, 'Slika je shranjena.');
  };
  const current = person.avatar;
  return (
    <section className="auth-section pf-avatar" aria-labelledby="pf-avatar-h">
      <h3 id="pf-avatar-h">Slika profila</h3>
      <div className="pf-avatar-head">
        <Avatar person={person} size={72} label="Trenutna slika profila" />
        <div>
          <b>{person.displayName}</b>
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
        <label htmlFor="pf-upload" className="pf-upload-btn">{busy ? 'Obdelujem …' : 'Naloži svojo sliko'}</label>
        {current && <button type="button" className="small" onClick={() => save(undefined, 'Slika je odstranjena.')}>Odstrani sliko</button>}
      </div>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <p className="note">Slika se v brskalniku pomanjša na 256 px in ostane v tvojem profilu; nikamor se ne pošilja.</p>
    </section>
  );
}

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
    if (form.title.trim().length > 80) errs.title = 'Naziv je predolg (največ 80 znakov).';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    saveOwnProfile({
      ...person, firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email, phone: form.phone.trim() || undefined,
      title: form.title.trim() || undefined, preferredContact: form.preferredContact || undefined,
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
      <Field label="Naziv ali funkcija (neobvezno)" error={errors.title} hint="Na primer: specialist urgentne medicine, specializant.">
        {(p) => <input {...p} value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} />}
      </Field>
      <div className="auth-grid2">
        <Field label="E-naslov" error={errors.email} hint="Na ta naslov dobiš povezavo za prijavo in obvestila.">
          {(p) => <input {...p} type="email" inputMode="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />}
        </Field>
        <Field label="Telefon (neobvezno)" error={errors.phone} hint="Za nujne zamenjave ob bolniški.">
          {(p) => <input {...p} type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" />}
        </Field>
      </div>
      <Field label="Najraje me kontaktirajte (neobvezno)">
        {(p) => (
          <select {...p} value={form.preferredContact} onChange={(e) => setForm({ ...form, preferredContact: e.target.value as typeof form.preferredContact })}>
            <option value="">brez želje</option>
            {Object.entries(PREFERRED_CONTACT_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        )}
      </Field>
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
      <p className="note">Izberi, o čem in kako te obveščamo.</p>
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
                    <input type="checkbox" checked={channelEnabled(prefs, ev.id, c.id)} onChange={(e) => toggle(ev.id, c.id, e.target.checked)} aria-label={`${ev.label}: ${c.label}`} />
                  </label>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <label className="auth-check auth-check-line">
        <input type="checkbox" checked={prefs.smsUrgent} onChange={(e) => change({ ...prefs, smsUrgent: e.target.checked })} />
        <span>SMS za nujne zamenjave (potrebna je telefonska številka)</span>
      </label>
      <label className="auth-check auth-check-line">
        <input type="checkbox" checked={prefs.quietEnabled} onChange={(e) => change({ ...prefs, quietEnabled: e.target.checked })} />
        <span>Tihe ure: brez obvestil, razen nujnih</span>
      </label>
      {prefs.quietEnabled && (
        <div className="auth-grid2 auth-quiet">
          <Field label="Tihe ure od">
            {(p) => <input {...p} type="time" value={prefs.quietFrom} onChange={(e) => change({ ...prefs, quietFrom: e.target.value || '22:00' })} />}
          </Field>
          <Field label="Tihe ure do">
            {(p) => <input {...p} type="time" value={prefs.quietTo} onChange={(e) => change({ ...prefs, quietTo: e.target.value || '07:00' })} />}
          </Field>
        </div>
      )}
      <div className="row"><button className="pri" type="submit" disabled={!dirty}>Shrani obvestila</button></div>
      <DemoNote>Nastavitve se shranijo; pošiljanje obvestil v demo različici ni povezano.</DemoNote>
    </form>
  );
}
