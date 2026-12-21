// Self-registration: the account is created as pending_approval and waits for the admin.
import { useState, type FormEvent } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { validatePerson, type FieldErrors } from '@/domain/accounts';
import type { PersonCategory } from '@/domain/types';
import { registerSelf } from './actions';
import { EMPTY_DRAFT, PersonFields, type PersonDraft } from './PersonFields';
import { DemoNote } from './ui';

export function RegisterPage() {
  const { person } = useSession();
  const accounts = useTable('accounts');
  const [draft, setDraft] = useState<PersonDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [doneEmail, setDoneEmail] = useState('');

  if (doneEmail) {
    return (
      <section className="auth-card" role="status">
        <h2>Registracija oddana</h2>
        <p>Račun za <b>{doneEmail}</b> čaka na odobritev admina urnika. Ko ga odobri, se prijaviš s povezavo na ta e-naslov.</p>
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
    if (Object.keys(errs).length) return;
    const account = registerSelf({ ...draft, category: draft.category as PersonCategory });
    setDoneEmail(account.email);
  };
  const errorCount = Object.keys(errors).length;

  return (
    <section className="auth-card">
      <h2>Registracija</h2>
      <p>Vpiši svoje podatke. Račun pred prvo prijavo odobri admin urnika; kategorijo in delež lahko ob odobritvi popravi.</p>
      {person && <p className="note">Trenutno si prijavljen(a) kot {person.displayName}. Obrazec ustvari nov, ločen račun.</p>}
      <form onSubmit={submit} noValidate>
        <PersonFields value={draft} onChange={setDraft} errors={errors} />
        {errorCount > 0 && <p className="auth-error" role="alert">Popravi označena polja ({errorCount}).</p>}
        <div className="row">
          <button className="pri" type="submit">Oddaj registracijo</button>
          <a className="auth-link" href="#prijava">Že imam račun: prijava</a>
        </div>
      </form>
      <DemoNote>Gesla ni: prijava poteka s povezavo na e-naslov. Podatki ostanejo v tem brskalniku.</DemoNote>
    </section>
  );
}
