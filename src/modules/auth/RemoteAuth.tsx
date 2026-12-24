// Sign-in, registration and password reset of the server build. Everything is checked again on the server.
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, api, replaceTemporaryPassword, signIn, signOutRemote } from '@/data/remote';
import { CATEGORY_LABELS } from '@/domain/accounts';
import type { PersonCategory, UnitId } from '@/domain/types';
import { Field, usePasswordToggle } from './ui';

const UNIT_NAMES: [UnitId, string][] = [['EZB', 'Enota za bolezni (EzB)'], ['EZP', 'Enota za poškodbe (EzP)'], ['MK', 'Mali kirurški (MK)'], ['POD', 'Opazovalnica'], ['PRIP', 'Pripravniki']];
const JOBS: PersonCategory[] = ['specialist', 'specializant', 'rotating_specializant', 'sekundarij', 'pripravnik'];
/** Test sign-ins of the demo data (server/seed.generated.json). Hidden with VITE_DEMO_LOGINS=0. */
export const DEMO_PASSWORD = 'Urnik-demo-2027';
/** Two roles, two sign-ins. The hosted demo (VITE_UC_REAL=1) carries the real schedules, so they are named after the people. */
const REAL_DEMO = import.meta.env.VITE_UC_REAL === '1';
export const DEMO_LOGINS: [email: string, label: string][] = REAL_DEMO
  ? [['specialist@urnik-uc.test', 'Mina Golc (specialist)']]
  : [['admin@urnik-uc.test', 'Vodja'], ['specialist@urnik-uc.test', 'Zaposleni']];
const SHOW_DEMO = import.meta.env.VITE_DEMO_LOGINS !== '0';

type View = 'login' | 'register' | 'registered' | 'forgot' | 'forgot-sent' | 'reset' | 'reset-done' | 'verify';
const resetToken = () => new URLSearchParams(window.location.search).get('reset') ?? '';
const verifyToken = () => new URLSearchParams(window.location.search).get('verify') ?? '';

export function RemoteAuth() {
  const [view, setView] = useState<View>(() => (verifyToken() ? 'verify' : resetToken() ? 'reset' : window.location.hash === '#registracija' ? 'register' : 'login'));
  const go = (v: View) => { setView(v); window.scrollTo(0, 0); };
  const [mailed, setMailed] = useState(false);
  const [typedMail, setTypedMail] = useState('');
  if (view === 'verify') return <Verify onBack={() => { window.history.replaceState(null, '', window.location.pathname); go('login'); }} />;
  if (view === 'register') return <Register onDone={(m) => { setMailed(m); go('registered'); }} onBack={() => go('login')} />;
  if (view === 'registered') return (
    <section className="auth-card auth-screen" role="status">
      <h2>Registracija oddana</h2>
      <p className="auth-lead">{mailed ? 'Na tvoj e-naslov smo poslali povezavo za potrditev (poglej tudi med vsiljeno pošto). ' : ''}Račun čaka na odobritev administratorja. Ko ga odobri, se prijaviš z e-pošto in geslom. Do takrat podatki urnika niso vidni.</p>
      <button className="pri auth-wide" onClick={() => go('login')}>Nazaj na prijavo</button>
    </section>
  );
  if (view === 'forgot' || view === 'forgot-sent') return <Forgot initialEmail={typedMail} sent={view === 'forgot-sent'} mailed={mailed} onSent={(m) => { setMailed(m); go('forgot-sent'); }} onBack={() => go('login')} />;
  if (view === 'reset' || view === 'reset-done') return <Reset done={view === 'reset-done'} onDone={() => go('reset-done')} onBack={() => { window.history.replaceState(null, '', window.location.pathname); go('login'); }} />;
  return <Login email={typedMail} setEmail={setTypedMail} onRegister={() => go('register')} onForgot={() => go('forgot')} />;
}

function Login({ email, setEmail, onRegister, onForgot }: { email: string; setEmail: (v: string) => void; onRegister: () => void; onForgot: () => void }) {
  const pw = usePasswordToggle();
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (mail: string, pw: string) => {
    setError(''); setBusy(true);
    try { await signIn(mail, pw, remember); if (['#prijava', '#registracija'].includes(window.location.hash)) window.location.hash = ''; }
    catch (e) { setError(e instanceof Error ? e.message : 'Prijava ni uspela.'); }
    finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) { setError('Vpiši e-pošto in geslo.'); return; }
    void run(email, password);
  };
  return (
    <section className="auth-card auth-screen">
      <h2>Prijava</h2>
      <p className="auth-lead">Prijava z e-pošto. Nove račune potrdi administrator.</p>
      <form onSubmit={submit} noValidate>
        <Field label="E-pošta">{(p) => <input {...p} name="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Geslo">{(p) => <input {...p} name="password" type={pw.type} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {pw.toggle}
        <label className="auth-remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>Zapomni si me na tej napravi</span></label>
        <p className="note">Ne vklopi na skupnem ali javnem računalniku.</p>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="pri auth-wide" type="submit" disabled={busy}>{busy ? 'Prijavljam …' : 'Prijavi se'}</button>
        <div className="row auth-actions">
          <button type="button" onClick={onRegister}>Ustvari račun</button>
          <button type="button" className="auth-ghost" onClick={onForgot}>Pozabljeno geslo</button>
        </div>
      </form>
      {SHOW_DEMO && (
        <div className="auth-quick" role="group" aria-label="Testni računi">
          <h3>{REAL_DEMO ? 'Demo dostop' : 'Testni računi (izmišljeni podatki)'}</h3>
          <p className="note">{DEMO_LOGINS.length > 1 ? 'Prijavi se kot ena od vlog.' : 'Ogled aplikacije kot zaposleni.'} Geslo: <code>{DEMO_PASSWORD}</code></p>
          {DEMO_LOGINS.map(([mail, label]) => (
            <button key={mail} type="button" className="auth-quick-btn" disabled={busy} onClick={() => { setEmail(mail); setPassword(DEMO_PASSWORD); void run(mail, DEMO_PASSWORD); }}>
              <span className="auth-quick-text"><b>{label}</b><span className="note">{mail}</span></span>
              <span className="auth-quick-go" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const EMPTY = { firstName: '', lastName: '', email: '', password: '', passwordConfirm: '', phone: '', category: '' as PersonCategory | '', units: [] as UnitId[], terms: false };

function Register({ onDone, onBack }: { onDone: (mailed: boolean) => void; onBack: () => void }) {
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [top, setTop] = useState('');
  const upd = (patch: Partial<typeof EMPTY>) => setF((c) => ({ ...c, ...patch }));
  // The same checks run on the server; these only save a round trip.
  const check = () => {
    const e: Record<string, string> = {};
    if (f.firstName.trim().length < 2) e.firstName = 'Vpiši ime.';
    if (f.lastName.trim().length < 2) e.lastName = 'Vpiši priimek.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'Vpiši veljaven e-naslov.';
    if (f.password.length < 8) e.password = 'Geslo naj ima vsaj 8 znakov.';
    else if (!/[A-Za-zČŠŽčšž]/.test(f.password) || !/\d/.test(f.password)) e.password = 'Geslo naj vsebuje vsaj eno črko in eno številko.';
    if (f.password !== f.passwordConfirm) e.passwordConfirm = 'Gesli se ne ujemata.';
    if (!/^\+?[\d\s/()-]{6,20}$/.test(f.phone.trim())) e.phone = 'Vpiši telefonsko številko, npr. 040 123 456.';
    if (!f.category) e.category = 'Izberi delovno mesto.';
    if (!f.units.length) e.units = 'Izberi vsaj en oddelek.';
    if (!f.terms) e.terms = 'Za registracijo se moraš strinjati s pogoji uporabe.';
    return e;
  };
  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = check();
    setErrors(e); setTop('');
    if (Object.keys(e).length) { setTop(`Popravi označena polja (${Object.keys(e).length}).`); return; }
    setBusy(true);
    try { const r = await api<{ mailed?: boolean }>('/register', f); onDone(!!r.mailed); }
    catch (err) {
      if (err instanceof ApiError) { setErrors(err.errors ?? {}); setTop(err.message); } else setTop('Registracija ni uspela.');
    } finally { setBusy(false); }
  };
  return (
    <section className="auth-card auth-screen">
      <h2>Ustvari račun</h2>
      <p className="auth-lead">Račun pred prvo prijavo odobri administrator urnika.</p>
      <form onSubmit={submit} noValidate>
        <div className="auth-grid2">
          <Field label="Ime" error={errors.firstName}>{(p) => <input {...p} name="firstName" autoComplete="given-name" value={f.firstName} onChange={(e) => upd({ firstName: e.target.value })} />}</Field>
          <Field label="Priimek" error={errors.lastName}>{(p) => <input {...p} name="lastName" autoComplete="family-name" value={f.lastName} onChange={(e) => upd({ lastName: e.target.value })} />}</Field>
        </div>
        <Field label="E-pošta" error={errors.email}>{(p) => <input {...p} name="email" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={(e) => upd({ email: e.target.value })} />}</Field>
        <Field label="Telefon" error={errors.phone}>{(p) => <input {...p} name="phone" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => upd({ phone: e.target.value })} />}</Field>
        <Field label="Geslo" error={errors.password} hint="Vsaj 8 znakov, s črko in številko.">{(p) => <input {...p} name="password" type="password" autoComplete="new-password" value={f.password} onChange={(e) => upd({ password: e.target.value })} />}</Field>
        <Field label="Potrditev gesla" error={errors.passwordConfirm}>{(p) => <input {...p} name="passwordConfirm" type="password" autoComplete="new-password" value={f.passwordConfirm} onChange={(e) => upd({ passwordConfirm: e.target.value })} />}</Field>
        <Field label="Delovno mesto" error={errors.category}>
          {(p) => (
            <select {...p} name="category" value={f.category} onChange={(e) => upd({ category: e.target.value as PersonCategory })}>
              <option value="">Izberi …</option>
              {JOBS.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          )}
        </Field>
        <fieldset className="auth-checks" aria-describedby={errors.units ? 'reg-units-e' : undefined}>
          <legend>Oddelek (enote, v katerih delam)</legend>
          <div className="auth-checks-list">
            {UNIT_NAMES.map(([id, name]) => (
              <label key={id} className="auth-check"><input type="checkbox" name={`unit-${id}`} checked={f.units.includes(id)} onChange={(e) => upd({ units: e.target.checked ? [...f.units, id] : f.units.filter((u) => u !== id) })} /> {name}</label>
            ))}
          </div>
          {errors.units && <div id="reg-units-e" className="auth-error">{errors.units}</div>}
        </fieldset>
        <div>
          <label className="auth-check"><input type="checkbox" name="terms" checked={f.terms} onChange={(e) => upd({ terms: e.target.checked })} /> <span>Strinjam se s pogoji uporabe</span></label>
          <details className="auth-terms"><summary>Pogoji uporabe</summary>
            <p className="note">Aplikacija je interno orodje za urnike urgentnega centra. Vpisuješ samo podatke, potrebne za razpored (ime, stik, enote, želje, odsotnosti). Želje in razloge odsotnosti vidijo lastnik, administrator in urednik enote; plačilne liste samo lastnik. Računa ne deliš z drugimi. Izračuni ur in plače so informativni in ne nadomeščajo uradne evidence.</p>
          </details>
          {errors.terms && <div className="auth-error">{errors.terms}</div>}
        </div>
        {top && <p className="auth-error" role="alert">{top}</p>}
        <button className="pri auth-wide" type="submit" disabled={busy}>{busy ? 'Pošiljam …' : 'Registriraj se'}</button>
        <div className="row auth-actions"><button type="button" onClick={onBack}>Že imam račun</button></div>
      </form>
    </section>
  );
}

function Verify({ onBack }: { onBack: () => void }) {
  const [state, setState] = useState<'wait' | 'ok' | string>('wait');
  useEffect(() => { api('/verify', { token: verifyToken() }).then(() => setState('ok')).catch((e) => setState(e instanceof Error ? e.message : 'Potrditev ni uspela.')); }, []);
  return (
    <section className="auth-card auth-screen" role="status">
      <h2>Potrditev e-naslova</h2>
      <p className="auth-lead">{state === 'wait' ? 'Potrjujem …' : state === 'ok' ? 'E-naslov je potrjen. Račun zdaj čaka na odobritev administratorja; o odločitvi dobiš sporočilo.' : state}</p>
      <button className="pri auth-wide" onClick={onBack}>Na prijavo</button>
    </section>
  );
}

function Forgot({ initialEmail, sent, mailed, onSent, onBack }: { initialEmail: string; sent: boolean; mailed: boolean; onSent: (mailed: boolean) => void; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setError('Vpiši veljaven e-naslov.'); return; }
    setBusy(true); setError('');
    try { const r = await api<{ mailed?: boolean }>('/forgot', { email }); onSent(!!r.mailed); } catch (err) { setError(err instanceof Error ? err.message : 'Ni uspelo.'); setBusy(false); }
  };
  return (
    <section className="auth-card auth-screen">
      <h2>Pozabljeno geslo</h2>
      {sent ? (
        <div role="status">
          <p className="auth-lead">{mailed ? 'Če račun obstaja, smo nanj poslali povezavo za novo geslo (velja 2 uri; poglej tudi med vsiljeno pošto).' : 'Če račun obstaja, je administrator urnika prejel tvojo prošnjo.'}{mailed ? '' : ' '} {mailed ? '' : 'Poslal ti bo enkratno povezavo, s katero nastaviš novo geslo (velja 24 ur).'}</p>
          <button className="pri auth-wide" onClick={onBack}>Nazaj na prijavo</button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <p className="auth-lead">Vpiši e-pošto računa. Prošnjo prejme administrator urnika in ti pošlje povezavo za novo geslo.</p>
          <Field label="E-pošta" error={error}>{(p) => <input {...p} name="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <button className="pri auth-wide" type="submit" disabled={busy}>{busy ? 'Pošiljam …' : 'Pošlji prošnjo'}</button>
          <div className="row auth-actions"><button type="button" onClick={onBack}>Nazaj na prijavo</button></div>
        </form>
      )}
    </section>
  );
}

function Reset({ done, onDone, onBack }: { done: boolean; onDone: () => void; onBack: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const pw = usePasswordToggle();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [top, setTop] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({}); setTop('');
    try { await api('/reset', { token: resetToken(), password, passwordConfirm: confirm }); onDone(); }
    catch (err) { if (err instanceof ApiError) { setErrors(err.errors ?? {}); if (!Object.keys(err.errors ?? {}).length) setTop(err.message); } }
  };
  return (
    <section className="auth-card auth-screen">
      <h2>Ponastavi geslo</h2>
      {done ? (
        <div role="status"><p className="auth-lead">Novo geslo je nastavljeno. Prijavi se z njim.</p><button className="pri auth-wide" onClick={onBack}>Na prijavo</button></div>
      ) : (
        <form onSubmit={submit} noValidate>
          <Field label="Novo geslo" error={errors.password} hint="Vsaj 8 znakov, s črko in številko.">{(p) => <input {...p} name="password" type={pw.type} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="Potrditev gesla" error={errors.passwordConfirm}>{(p) => <input {...p} name="passwordConfirm" type={pw.type} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
          {pw.toggle}
          {top && <p className="auth-error" role="alert">{top}</p>}
          <button className="pri auth-wide" type="submit">Shrani novo geslo</button>
          <div className="row auth-actions"><button type="button" onClick={onBack}>Nazaj na prijavo</button></div>
        </form>
      )}
    </section>
  );
}

/** Shown instead of the app after a sign-in with the password the administrator set. */
export function ForcedPasswordChange({ name, askEmail }: { name?: string; askEmail?: boolean }) {
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const pw = usePasswordToggle();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [top, setTop] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrors({}); setTop('');
    if (password !== confirm) { setErrors({ passwordConfirm: 'Gesli se ne ujemata.' }); return; }
    if (askEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setErrors({ email: 'Vpiši svoj veljaven e-naslov.' }); return; }
    setBusy(true);
    try { await replaceTemporaryPassword(current, password, askEmail ? email : undefined); }
    catch (err) { if (err instanceof ApiError && Object.keys(err.errors ?? {}).length) setErrors(err.errors); else setTop(err instanceof Error ? err.message : 'Gesla ni bilo mogoče shraniti.'); }
    finally { setBusy(false); }
  };
  return (
    <section className="auth-card auth-screen">
      <h2>Nastavi svoje geslo</h2>
      <p className="auth-lead">{name ? `${name}, prijavil(a) si se z začasnim geslom.` : 'Prijavil(a) si se z začasnim geslom.'} Preden nadaljuješ, si izberi svoje geslo. Začasno po tem ne velja več.</p>
      <form onSubmit={submit} noValidate>
        <Field label="Začasno geslo" error={errors.current}>{(p) => <input {...p} name="current" type={pw.type} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
        {askEmail && <Field label="Tvoj e-naslov" error={errors.email} hint="Z njim se odslej prijavljaš in nanj dobiš sporočila.">{(p) => <input {...p} name="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>}
        <Field label="Novo geslo" error={errors.password} hint="Vsaj 8 znakov, s črko in številko.">{(p) => <input {...p} name="password" type={pw.type} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Field label="Potrditev gesla" error={errors.passwordConfirm}>{(p) => <input {...p} name="passwordConfirm" type={pw.type} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        {pw.toggle}
        {top && <p className="auth-error" role="alert">{top}</p>}
        <button className="pri auth-wide" type="submit" disabled={busy || !current || !password}>{busy ? 'Shranjujem …' : 'Shrani geslo in nadaljuj'}</button>
        <div className="row auth-actions"><button type="button" onClick={() => { void signOutRemote(); }}>Odjava</button></div>
      </form>
    </section>
  );
}
