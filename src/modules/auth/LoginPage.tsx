// Sign-in with a simulated magic link. No passwords anywhere in the demo.
import { useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { isValidEmail, normalizeEmail, ROLE_LABELS, statusLabel } from '@/domain/accounts';
import type { UserAccount } from '@/domain/types';
import { navigate } from '@/ui/router';
import { acceptInvitation } from './actions';
import { DemoNote, Field } from './ui';
import { EMPLOYEE_PERSON_ID } from '@/data/seed';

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
    signInAs(account.personId);
    // Inside AuthGate the content appears by itself; on the sign-in route go to the profile.
    // After a sign-out the hash is still #prijava (or #registracija): go to the start page, not to "already signed in".
    if (!embedded) navigate('profil');
    else if (['#prijava', '#registracija'].includes(window.location.hash)) navigate('urnik');
  };

  const back = <button type="button" onClick={() => setStep({ kind: 'form' })}>Nazaj</button>;
  const demoAccounts = accounts.filter((a) => a.status !== 'disabled')
    .filter((a) => a.roles.some((r) => r !== 'employee') || a.status !== 'active' || a.personId === EMPLOYEE_PERSON_ID);

  return (
    <section className="auth-card">
      <h2>Prijava</h2>
      {step.kind === 'form' && (
        <>
          <p>Vpiši e-naslov. Poslali ti bomo povezavo za prijavo, gesla ne potrebuješ.</p>
          <form onSubmit={submit} noValidate>
            <Field label="E-naslov" error={error}>
              {(p) => <input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ime@demo.invalid" />}
            </Field>
            <div className="row">
              <button className="pri" type="submit">Pošlji povezavo za prijavo</button>
              <a className="auth-link" href="#registracija">Nimam računa: registracija</a>
            </div>
          </form>
          <DemoNote>Prijava je simulirana: e-pošta se ne pošlje, gesel ni. V naslednjem koraku povezavo odpreš z gumbom.</DemoNote>
          <details className="auth-details">
            <summary>Demo računi za preizkus</summary>
            <ul className="auth-demo-list">
              {demoAccounts.map((a) => (
                <li key={a.id}>
                  <button type="button" className="small" onClick={() => { setEmail(a.email); setError(''); }}>{a.email}</button>
                  <span className="note">
                    {persons.find((p) => p.id === a.personId)?.displayName}: {a.status === 'active' ? a.roles.map((r) => ROLE_LABELS[r]).join(', ') : statusLabel(a)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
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
