// Self-registration: the account is created as pending_approval and waits for the admin.
import { useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { validatePerson, type FieldErrors } from '@/domain/accounts';
import type { PersonCategory } from '@/domain/types';
import { registerSelf } from './actions';
import { EMPTY_DRAFT, PersonFields, type PersonDraft } from './PersonFields';
import { DemoNote, Field } from './ui';

export function RegisterPage() {
  const { person } = useSession();
  const accounts = useTable('accounts');
  const [draft, setDraft] = useState<PersonDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [doneEmail, setDoneEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pwError, setPwError] = useState('');

  if (doneEmail) {
    return (
      <section className="auth-card auth-screen" role="status">
        <h2>Registracija oddana</h2>
        <p>Račun za <b>{doneEmail}</b> čaka na odobritev admina urnika. Ko ga odobri, se prijaviš s to e-pošto in geslom. Do takrat ne vidiš nobenih podatkov urnika.</p>
        <div className="row">
          <a className="auth-link" href="#prijava">Na prijavo</a>
          <button onClick={() => { setDraft(EMPTY_DRAFT); setDoneEmail(''); }}>Nova registracija</button>
        </div>
        <DemoNote>Odobritev preizkusiš kot admin na zavihku Uporabniki.</DemoNote>
      </section>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validatePerson(draft, accounts.map((a) => a.email), { requireUnits: true });
    setErrors(errs);
    const pwBad = password.length < 8;
    setPwError(pwBad ? 'Geslo naj ima vsaj 8 znakov.' : '');
    if (Object.keys(errs).length || pwBad) return;
    setPassword('');
    const account = registerSelf({ ...draft, category: draft.category as PersonCategory });
    setDoneEmail(account.email);
  };
  const errorCount = Object.keys(errors).length;

  return (
    <section className="auth-card auth-screen">
      <h2>Ustvari račun</h2>
      <p>Vpiši svoje podatke. Račun pred prvo prijavo odobri admin urnika; kategorijo in delež lahko ob odobritvi popravi.</p>
      {person && <p className="note">Trenutno si prijavljen(a) kot {person.displayName}. Obrazec ustvari nov, ločen račun.</p>}
      <form onSubmit={submit} noValidate>
        <PersonFields value={draft} onChange={setDraft} errors={errors} />
        <Field label="Geslo" error={pwError} hint="Vsaj 8 znakov.">
          {(p) => <input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        {errorCount > 0 && <p className="auth-error" role="alert">Popravi označena polja ({errorCount}).</p>}
        <div className="row">
          <button className="pri" type="submit">Registriraj se</button>
          <a className="auth-link" href="#prijava">Že imam račun</a>
        </div>
      </form>
      <DemoNote>Geslo se ne shrani, zato ne vpisuj pravega. Podatki ostanejo v tem brskalniku.</DemoNote>
    </section>
  );
}
