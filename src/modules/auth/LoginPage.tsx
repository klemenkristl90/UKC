// Sign-in with a simulated magic link. No passwords anywhere in the demo.
import { useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { isValidEmail, normalizeEmail } from '@/domain/accounts';
import type { UserAccount } from '@/domain/types';
import { navigate } from '@/ui/router';
import { acceptInvitation } from './actions';
import { DemoNote, Field } from './ui';
import { ADMIN_PERSON_ID, EMPLOYEE_PERSON_ID } from '@/data/seed';
import { Avatar } from '@/ui/Avatar';

type Step =
  | { kind: 'form' }
  | { kind: 'sent'; account: UserAccount }
  | { kind: 'blocked'; account: UserAccount }
  | { kind: 'unknown'; email: string };

export function LoginPage({ embedded }: { embedded?: boolean }) {
  const { person, signInAs, signOut } = useSession();
  const accounts = useTable('accounts');
  const persons = useTable('persons');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [remember, setRemember] = useState(true);

  if (person) {
    return (
      <section className="auth-card">
        <h2>Prijava</h2>
        <p>Prijavljen(a) si kot <b>{person.displayName}</b>.</p>
        <div className="row">
          <button className="pri" onClick={() => navigate('profil')}>Moj profil</button>
          <button onClick={signOut}>Odjava</button>
        </div>
      </section>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const mail = normalizeEmail(email);
    if (!isValidEmail(mail)) { setError('Vpiši veljaven e-naslov.'); return; }
    setError('');
    const account = accounts.find((a) => normalizeEmail(a.email) === mail);
    if (!account) setStep({ kind: 'unknown', email: mail });
    else if (account.status === 'active' || account.status === 'invited') setStep({ kind: 'sent', account });
    else setStep({ kind: 'blocked', account });
  };

  const openLink = (account: UserAccount) => {
    if (account.status === 'invited') acceptInvitation(account);
    signInAs(account.personId, remember);
    // Inside AuthGate the content appears by itself; on the sign-in route go to the profile.
    // After a sign-out the hash is still #prijava (or #registracija): go to the start page, not to "already signed in".
    if (!embedded) navigate('profil');
    else if (['#prijava', '#registracija'].includes(window.location.hash)) navigate('urnik');
  };

  const back = <button type="button" onClick={() => setStep({ kind: 'form' })}>Nazaj</button>;

  return (
    <section className="auth-card">
      <h2>Prijava</h2>
      {step.kind === 'form' && (
        <>
          <div className="auth-quick" role="group" aria-label="Hitra prijava z demo računom">
            <h3>Demo računa</h3>
            {[ADMIN_PERSON_ID, EMPLOYEE_PERSON_ID].map((pid) => {
              const a = accounts.find((x) => x.personId === pid && x.status === 'active');
              const p = persons.find((x) => x.id === pid);
              if (!a || !p) return null;
              return (
                <button key={pid} type="button" className="auth-quick-btn" onClick={() => { signInAs(a.personId, remember); if (['#prijava', '#registracija'].includes(window.location.hash)) navigate('urnik'); }}>
                  <Avatar person={p} size={44} />
                  <span><b>{p.displayName}</b><span className="note">{a.roles.includes('superadmin') ? 'Admin urnika (pripravlja urnik)' : 'Zaposlena (pogled zaposlenega)'}</span></span>
                  <span className="auth-quick-go" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
          <p className="auth-or"><span>ali z e-naslovom</span></p>
          <form onSubmit={submit} noValidate>
            <Field label="E-naslov" error={error}>
              {(p) => <input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ime@ukc.invalid" />}
            </Field>
            <label className="auth-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>Zapomni si me na tej napravi</span></label>
            <div className="row">
              <button className="pri" type="submit">Pošlji povezavo za prijavo</button>
              <a className="auth-link" href="#registracija">Nimam računa: registracija</a>
            </div>
          </form>
          <DemoNote>Prijava je simulirana: e-pošta se ne pošlje, gesel ni (v pravi različici povezavo klikneš v e-pošti). Z "Zapomni si me" ostaneš prijavljen tudi po zaprtju brskalnika.</DemoNote>
        </>
      )}
      {step.kind === 'sent' && (
        <div role="status">
          <h3>{step.account.status === 'invited' ? 'Povabilo čaka' : 'Povezava poslana'}</h3>
          <p>
            {step.account.status === 'invited'
              ? <>Za <b>{step.account.email}</b> je admin pripravil povabilo. Z odprtjem povezave račun aktiviraš.</>
              : <>Na <b>{step.account.email}</b> smo poslali povezavo za prijavo. Velja 15 minut in jo lahko uporabiš enkrat.</>}
          </p>
          <div className="row">
            <button className="pri" onClick={() => openLink(step.account)}>Odpri povezavo (demo)</button>
            {back}
          </div>
          <DemoNote>V pravi različici klikneš povezavo v e-pošti. Tukaj jo nadomešča gumb.</DemoNote>
        </div>
      )}
      {step.kind === 'blocked' && (
        <div role="alert">
          <h3>{step.account.status === 'pending_approval' ? 'Račun čaka na odobritev' : 'Račun ni aktiven'}</h3>
          <p>
            {step.account.status === 'pending_approval'
              ? 'Registracijo mora najprej odobriti admin urnika. Ko jo odobri, se lahko prijaviš.'
              : step.account.rejected ? 'Registracija je bila zavrnjena. Obrni se na admina urnika.' : 'Račun je onemogočen. Obrni se na admina urnika.'}
          </p>
          <div className="row">{back}</div>
        </div>
      )}
      {step.kind === 'unknown' && (
        <div role="alert">
          <h3>Računa ni</h3>
          <p>Za <b>{step.email}</b> ni računa. Preveri naslov ali se registriraj.</p>
          <div className="row">
            <button className="pri" onClick={() => navigate('registracija')}>Registracija</button>
            {back}
          </div>
          <DemoNote>Prava različica zaradi varnosti ne razkrije, ali račun obstaja: vedno pokaže »Povezava poslana«.</DemoNote>
        </div>
      )}
    </section>
  );
}
