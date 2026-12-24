// Sign-in with e-mail and password, plus "forgotten password". In the demo nothing is sent and
// the password is not checked or stored; production hands both to the auth service.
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
  | { kind: 'forgot' }
  | { kind: 'forgot-sent'; email: string }
  | { kind: 'reset'; email: string }
  | { kind: 'reset-done' }
  | { kind: 'blocked'; account: UserAccount }
  | { kind: 'unknown'; email: string };

export function LoginPage({ embedded }: { embedded?: boolean }) {
  const { person, signInAs, signOut } = useSession();
  const accounts = useTable('accounts');
  const persons = useTable('persons');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'form' });
  const [remember, setRemember] = useState(false);
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState('');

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

  const enter = (account: UserAccount) => {
    if (account.status === 'invited') acceptInvitation(account);
    signInAs(account.personId, remember);
    // Inside AuthGate the content appears by itself; on the sign-in route go to the profile.
    // After a sign-out the hash is still #prijava (or #registracija): go to the start page, not to "already signed in".
    if (!embedded) navigate('profil');
    else if (['#prijava', '#registracija'].includes(window.location.hash)) navigate('urnik');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const mail = normalizeEmail(email);
    const mailOk = isValidEmail(mail);
    setError(mailOk ? '' : 'Vpiši veljaven e-naslov.');
    setPwError(password ? '' : 'Vpiši geslo.');
    if (!mailOk || !password) return;
    const account = accounts.find((a) => normalizeEmail(a.email) === mail);
    if (!account) setStep({ kind: 'unknown', email: mail });
    else if (account.status === 'active' || account.status === 'invited') enter(account);
    else setStep({ kind: 'blocked', account });
  };

  const sendReset = (e: FormEvent) => {
    e.preventDefault();
    const mail = normalizeEmail(email);
    if (!isValidEmail(mail)) { setError('Vpiši veljaven e-naslov.'); return; }
    setError('');
    setStep({ kind: 'forgot-sent', email: mail });
  };

  const saveNew = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setPwError('Geslo naj ima vsaj 8 znakov.'); return; }
    setPwError(''); setPassword('');
    setStep({ kind: 'reset-done' });
  };

  const back = <button type="button" onClick={() => { setStep({ kind: 'form' }); setError(''); setPwError(''); }}>Nazaj na prijavo</button>;

  return (
    <section className="auth-card auth-screen">
      <h2>{step.kind === 'forgot' || step.kind === 'forgot-sent' ? 'Pozabljeno geslo' : step.kind === 'reset' || step.kind === 'reset-done' ? 'Ponastavi geslo' : 'Prijava'}</h2>
      {step.kind === 'form' && <p className="auth-lead">Prijava z e-pošto. Nove račune potrdi administrator.</p>}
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
                  <span><b>{p.displayName}</b><span className="note">{a.roles.includes('superadmin') ? 'Vodja urnika (pripravlja urnik)' : 'Zaposlena (pogled zaposlenega)'}</span></span>
                  <span className="auth-quick-go" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
          <p className="auth-or"><span>ali z e-pošto in geslom</span></p>
          <form onSubmit={submit} noValidate>
            <Field label="E-pošta" error={error}>
              {(p) => <input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
            </Field>
            <Field label="Geslo" error={pwError}>
              {(p) => <input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <label className="auth-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>Zapomni si me na tej napravi</span></label>
            <button className="pri auth-wide" type="submit">Prijavi se</button>
            <div className="row auth-actions">
              <button type="button" onClick={() => navigate('registracija')}>Ustvari račun</button>
              <button type="button" className="auth-ghost" onClick={() => { setStep({ kind: 'forgot' }); setError(''); setPwError(''); }}>Pozabljeno geslo</button>
            </div>
          </form>
          <DemoNote>Gesla se ne preverja in ne shrani, zato ne vpisuj pravega. V pravi različici prijavo in gesla hrani varna prijavna storitev. Z "Zapomni si me" ostaneš prijavljen tudi po zaprtju brskalnika.</DemoNote>
        </>
      )}
      {step.kind === 'forgot' && (
        <form onSubmit={sendReset} noValidate>
          <p className="auth-lead">Vpiši e-pošto računa. Poslali ti bomo povezavo, s katero nastaviš novo geslo.</p>
          <Field label="E-pošta" error={error}>
            {(p) => <input {...p} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <button className="pri auth-wide" type="submit">Pošlji povezavo</button>
          <div className="row auth-actions">{back}</div>
        </form>
      )}
      {step.kind === 'forgot-sent' && (
        <div role="status">
          <p className="auth-lead">Če za <b>{step.email}</b> obstaja račun, je povezava za novo geslo na poti. Velja 60 minut.</p>
          <div className="row auth-actions">
            <button className="pri" onClick={() => { setPassword(''); setStep({ kind: 'reset', email: step.email }); }}>Odpri povezavo (demo)</button>
            {back}
          </div>
          <DemoNote>E-pošta ni poslana. V pravi različici klikneš povezavo v e-pošti, tukaj jo nadomešča gumb.</DemoNote>
        </div>
      )}
      {step.kind === 'reset' && (
        <form onSubmit={saveNew} noValidate>
          <p className="auth-lead">Nastavi novo geslo za <b>{step.email}</b>.</p>
          <Field label="Novo geslo" error={pwError}>
            {(p) => <input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <button className="pri auth-wide" type="submit">Shrani novo geslo</button>
          <div className="row auth-actions">{back}</div>
        </form>
      )}
      {step.kind === 'reset-done' && (
        <div role="status">
          <p className="auth-lead">Novo geslo je nastavljeno. Prijavi se z njim.</p>
          <div className="row auth-actions">{back}</div>
          <DemoNote>Geslo ni bilo nikamor shranjeno.</DemoNote>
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
          <DemoNote>Prava različica zaradi varnosti ne razkrije, ali račun obstaja: pokaže samo »E-pošta ali geslo ni pravilno«.</DemoNote>
        </div>
      )}
    </section>
  );
}
