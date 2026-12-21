// Zahteve: an employee files requests and follows their state; the administrator answers them.
import { ShareButton } from '@/ui/ShareButton';
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { formatDate } from '@/domain/dates';
import { isOpen, MAX_ATTACHMENT_BYTES, REQUEST_EFFECT, REQUEST_STATUS_LABEL, REQUEST_TYPE_LABEL, REQUEST_TYPES, type RequestDraft } from '@/domain/requests';
import type { RequestStatus, RequestType, StaffRequest } from '@/domain/types';
import { Field } from '@/modules/auth/ui';
import { today as getToday } from '@/modules/schedule/today';
import { cancelRequest, decideRequest, saveRequest, takeIntoReview, type Result } from './actions';

const STATUS_CLASS: Record<RequestStatus, string> = { draft: '', submitted: 'blue', in_review: 'amber', approved: 'green', rejected: 'red', cancelled: 'mute' };
const when = (iso?: string) => (iso ? `${formatDate(iso.slice(0, 10))} ob ${iso.slice(11, 16)}` : '–');
const period = (r: Pick<StaffRequest, 'from' | 'to'>) => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)} – ${formatDate(r.to)}`);

const shareText = (r: StaffRequest) => `Oddal(a) sem zahtevo: ${REQUEST_TYPE_LABEL[r.type]}, ${period(r)}. Prosim za pregled v Urnik UC, Zahteve.`;

export function StatusBadge({ status }: { status: RequestStatus }) {
  return <span className={`badge req-status ${STATUS_CLASS[status]}`}>{REQUEST_STATUS_LABEL[status]}</span>;
}

export function RequestsPage() {
  const { person, isAdmin } = useSession();
  const requests = useTable('requests');
  const persons = useTable('persons');
  const swaps = useTable('swaps');
  const [view, setView] = useState<'open' | 'all' | 'mine'>(isAdmin ? 'open' : 'mine');
  const [typeFilter, setTypeFilter] = useState<RequestType | ''>('');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | ''>('');
  const [editing, setEditing] = useState<StaffRequest | 'new' | null>(null);
  const [msg, setMsg] = useState<Result | null>(null);
  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  if (!person) return null;

  const mine = requests.filter((r) => r.personId === person.id);
  const waiting = requests.filter((r) => isOpen(r) && r.personId !== person.id);
  const base = view === 'mine' ? mine : view === 'open' ? waiting : requests.filter((r) => r.status !== 'draft' || r.personId === person.id);
  const list = base.filter((r) => (!typeFilter || r.type === typeFilter) && (!statusFilter || r.status === statusFilter)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const mySwaps = swaps.filter((s) => (s.requesterId === person.id || s.counterpartId === person.id) && ['waiting_counterpart', 'waiting_admin'].includes(s.status));
  const done = (r: Result) => { setMsg(r); if (r.ok) setEditing(null); };

  return (
    <section className="req">
      <div className="row req-head">
        <h2>Zahteve</h2>
        {editing === null && <button type="button" className="pri" onClick={() => { setEditing('new'); setMsg(null); }}>＋ Nova zahteva</button>}
      </div>
      <p className="note">Dopust, bolniška, nega otroka, izobraževanje, želena izmena, nedosegljivost, popravek ur in drugo. Potrjena zahteva se sama upošteva v urniku oziroma evidenci.</p>
      {msg && <p className={msg.ok ? 'req-ok' : 'auth-error'} role={msg.ok ? 'status' : 'alert'}>{msg.message}</p>}

      {editing !== null && <RequestForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} personId={person.id} onDone={done} onCancel={() => setEditing(null)} />}

      {isAdmin && (
        <div className="seg" role="group" aria-label="Pogled">
          <button type="button" className={view === 'open' ? 'active' : ''} aria-pressed={view === 'open'} onClick={() => setView('open')}>Za obravnavo ({waiting.length})</button>
          <button type="button" className={view === 'all' ? 'active' : ''} aria-pressed={view === 'all'} onClick={() => setView('all')}>Vse zahteve</button>
          <button type="button" className={view === 'mine' ? 'active' : ''} aria-pressed={view === 'mine'} onClick={() => setView('mine')}>Moje ({mine.length})</button>
        </div>
      )}
      <div className="row req-filters">
        <label>Vrsta <select className="small" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as RequestType | '')}><option value="">Vse</option>{REQUEST_TYPES.filter((t) => t !== 'swap').map((t) => <option key={t} value={t}>{REQUEST_TYPE_LABEL[t]}</option>)}</select></label>
        <label>Stanje <select className="small" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as RequestStatus | '')}><option value="">Vsa</option>{(Object.keys(REQUEST_STATUS_LABEL) as RequestStatus[]).map((s) => <option key={s} value={s}>{REQUEST_STATUS_LABEL[s]}</option>)}</select></label>
      </div>

      {list.length === 0 ? (
        <p className="placeholder">{view === 'open' ? 'Nobena zahteva ne čaka na obravnavo.' : view === 'mine' ? 'Nimaš še nobene zahteve. Začni z gumbom »Nova zahteva«.' : 'Ni zahtev za izbrani filter.'}</p>
      ) : (
        <ul className="req-list">
          {list.map((r) => (
            <RequestCard key={r.id} r={r} name={nameOf.get(r.personId) ?? r.personId} own={r.personId === person.id} admin={isAdmin} adminId={person.id}
              onEdit={() => { setEditing(r); setMsg(null); window.scrollTo(0, 0); }} onResult={setMsg} deciderName={r.decidedBy ? nameOf.get(r.decidedBy) : undefined} />
          ))}
        </ul>
      )}

      {view === 'mine' && mySwaps.length > 0 && (
        <div className="panel">
          <h3>Zamenjave v teku</h3>
          <ul className="req-swaps">
            {mySwaps.map((s) => <li key={s.id}>{nameOf.get(s.requesterId)} ⇄ {s.counterpartId ? nameOf.get(s.counterpartId) : 'borza'}, {s.fromCode} {formatDate(s.fromDate)} <span className="badge">{s.status === 'waiting_admin' ? 'čaka administratorja' : 'čaka sodelavca'}</span></li>)}
          </ul>
          <a className="btn" href="#menjave">Odpri menjave</a>
        </div>
      )}
    </section>
  );
}

function RequestCard({ r, name, own, admin, adminId, onEdit, onResult, deciderName }: { r: StaffRequest; name: string; own: boolean; admin: boolean; adminId: string; onEdit: () => void; onResult: (r: Result) => void; deciderName?: string }) {
  const [comment, setComment] = useState('');
  const canDecide = admin && !own && isOpen(r);
  return (
    <li className="panel req-card" data-status={r.status}>
      <div className="row req-card-top">
        <b>{REQUEST_TYPE_LABEL[r.type]}</b>
        <StatusBadge status={r.status} />
        <span className="req-period">{period(r)}</span>
      </div>
      {(!own || admin) && <div className="req-who">Vlagatelj: <b>{name}</b></div>}
      {r.type === 'shift_wish' && r.shiftCode && <div>Želena izmena: <b>{r.shiftCode}</b></div>}
      {r.type === 'hours' && <div>Popravek: <b>{r.hours! > 0 ? '+' : ''}{String(r.hours).replace('.', ',')} h</b></div>}
      {r.description && <p className="req-desc">{r.description}</p>}
      {r.attachmentData && <p><a href={r.attachmentData} download={r.attachmentName ?? 'priloga'}>📎 {r.attachmentName ?? 'Priloga'}</a></p>}
      <p className="note">Oddano: {when(r.submittedAt)} · zadnja sprememba: {when(r.updatedAt)}</p>
      {(r.adminComment || r.decidedAt) && (
        <div className="req-answer">
          <b>Odgovor administratorja{deciderName ? ` (${deciderName})` : ''}:</b> {r.adminComment || (r.status === 'approved' ? 'Potrjeno.' : 'Brez komentarja.')}
          {r.applied && <div className="note">Upoštevano: {r.applied}.</div>}
        </div>
      )}
      {own && ['draft', 'submitted'].includes(r.status) && (
        <div className="row req-actions">
          <button type="button" className="small" onClick={onEdit}>{r.status === 'draft' ? 'Uredi in oddaj' : 'Uredi'}</button>
          <button type="button" className="small" onClick={() => onResult(cancelRequest(adminId, r.id))}>Prekliči</button>
          {r.status === 'submitted' && <ShareButton route="zahteve" text={shareText(r)} />}
        </div>
      )}
      {canDecide && (
        <div className="req-decide">
          <label htmlFor={`rc-${r.id}`}>Komentar administratorja</label>
          <textarea id={`rc-${r.id}`} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Odgovor vlagatelju (pri zavrnitvi obvezen)" />
          <div className="row req-actions">
            {r.status === 'submitted' && <button type="button" className="small" onClick={() => onResult(takeIntoReview(adminId, r.id))}>Vzemi v obravnavo</button>}
            <button type="button" className="small pri" onClick={() => onResult(decideRequest(adminId, r.id, true, comment))}>Potrdi</button>
            <button type="button" className="small" onClick={() => onResult(decideRequest(adminId, r.id, false, comment))}>Zavrni</button>
          </div>
        </div>
      )}
    </li>
  );
}

function RequestForm({ initial, personId, onDone, onCancel }: { initial: StaffRequest | null; personId: string; onDone: (r: Result) => void; onCancel: () => void }) {
  const types = useTable('shiftTypes');
  const today = getToday();
  const [d, setD] = useState<RequestDraft>(() => initial
    ? { type: initial.type, from: initial.from, to: initial.to, description: initial.description, shiftCode: initial.shiftCode, hours: initial.hours, attachmentName: initial.attachmentName, attachmentData: initial.attachmentData }
    : { type: 'leave', from: today, to: today, description: '' });
  const [hoursText, setHoursText] = useState(initial?.hours != null ? String(initial.hours).replace('.', ',') : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState('');
  const upd = (patch: Partial<RequestDraft>) => setD((c) => ({ ...c, ...patch }));
  const submit = (send: boolean) => {
    const res = saveRequest(personId, { ...d, hours: d.type === 'hours' ? Number(hoursText.replace(',', '.')) : undefined }, send, initial?.id);
    if (!res.ok && res.errors) setErrors(res.errors); else onDone(res);
  };
  const pickFile = (file: File | undefined) => {
    setFileError('');
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) { setFileError('Priloga je lahko velika največ 1,5 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => upd({ attachmentName: file.name, attachmentData: String(reader.result) });
    reader.readAsDataURL(file);
  };
  const shiftCodes = types.filter((t) => t.kind === 'shift');
  return (
    <form className="panel req-form" onSubmit={(e) => { e.preventDefault(); submit(true); }} noValidate>
      <h3>{initial ? 'Uredi zahtevo' : 'Nova zahteva'}</h3>
      <Field label="Vrsta zahteve" error={errors.type}>
        {(p) => <select {...p} name="type" value={d.type} onChange={(e) => { upd({ type: e.target.value as RequestType }); setErrors({}); }}>{REQUEST_TYPES.map((t) => <option key={t} value={t}>{REQUEST_TYPE_LABEL[t]}</option>)}</select>}
      </Field>
      <p className="note req-effect">{REQUEST_EFFECT[d.type]}</p>
      {d.type === 'swap' ? (
        <div className="row"><a className="btn pri" href="#menjave">Odpri menjave</a><button type="button" onClick={onCancel}>Zapri</button></div>
      ) : (
        <>
          <div className="auth-grid2">
            <Field label={d.type === 'hours' ? 'Datum' : 'Od'} error={errors.from}>{(p) => <input {...p} name="from" type="date" value={d.from} onChange={(e) => upd({ from: e.target.value, to: d.to < e.target.value || d.type === 'hours' ? e.target.value : d.to })} />}</Field>
            {d.type !== 'hours' && <Field label="Do" error={errors.to}>{(p) => <input {...p} name="to" type="date" value={d.to} min={d.from} onChange={(e) => upd({ to: e.target.value })} />}</Field>}
          </div>
          {d.type === 'shift_wish' && (
            <Field label="Želena izmena" error={errors.shiftCode}>
              {(p) => <select {...p} name="shiftCode" value={d.shiftCode ?? ''} onChange={(e) => upd({ shiftCode: e.target.value })}><option value="">Izberi …</option>{shiftCodes.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}</option>)}</select>}
            </Field>
          )}
          {d.type === 'hours' && (
            <Field label="Popravek ur (+ ali −)" error={errors.hours} hint="Npr. 2 za dve dodatni uri ali -1,5.">
              {(p) => <input {...p} name="hours" inputMode="decimal" value={hoursText} onChange={(e) => setHoursText(e.target.value)} />}
            </Field>
          )}
          <Field label="Opis" error={errors.description}>{(p) => <textarea {...p} name="description" rows={3} value={d.description} onChange={(e) => upd({ description: e.target.value })} />}</Field>
          <div className="auth-field">
            <label htmlFor="req-file">Priloga (neobvezno, npr. potrdilo)</label>
            <input id="req-file" type="file" accept=".pdf,image/*" onChange={(e) => pickFile(e.target.files?.[0])} />
            {d.attachmentName && <span className="note">Priložena: {d.attachmentName} <button type="button" className="small" onClick={() => upd({ attachmentName: undefined, attachmentData: undefined })}>Odstrani</button></span>}
            {fileError && <div className="auth-error">{fileError}</div>}
          </div>
          <div className="row req-actions">
            <button type="submit" className="pri">Oddaj zahtevo</button>
            <button type="button" onClick={() => submit(false)}>Shrani osnutek</button>
            <button type="button" className="auth-ghost" onClick={onCancel}>Prekliči urejanje</button>
          </div>
        </>
      )}
    </form>
  );
}
