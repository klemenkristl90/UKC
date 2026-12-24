// Requests for an absence (shown inside Menjave in odsotnosti) and late wishes (shown inside Moje želje):
// the employee files them and follows their state; the administrator answers them in Menjave in odsotnosti.
import { ShareButton } from '@/ui/ShareButton';
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { formatDate } from '@/domain/dates';
import { leaveBlockAuto } from '@/domain/leaveDays';
import { isOpen, MAX_ATTACHMENT_BYTES, REQUEST_EFFECT, REQUEST_KINDS, REQUEST_STATUS_LABEL, REQUEST_TYPE_LABEL, type RequestDraft, type RequestScope } from '@/domain/requests';
import type { RequestStatus, RequestType, StaffRequest } from '@/domain/types';
import { Field } from '@/modules/auth/ui';
import { timeLabel } from '@/modules/other/ui';
import { today as getToday } from '@/modules/schedule/today';
import { cancelRequest, decideRequest, saveRequest, shiftsInPeriod, takeIntoReview, type Result } from './actions';

const STATUS_CLASS: Record<RequestStatus, string> = { draft: '', submitted: 'blue', in_review: 'amber', approved: 'green', rejected: 'red', cancelled: 'mute' };
const when = (iso?: string) => (iso ? timeLabel(iso).replace(/ (\d\d:\d\d)$/, ' ob $1') : '–');
const period = (r: Pick<StaffRequest, 'from' | 'to'>) => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)} – ${formatDate(r.to)}`);

const shareText = (r: StaffRequest) => `Oddal(a) sem zahtevo: ${REQUEST_TYPE_LABEL[r.type]}, ${period(r)}. Prosim za pregled v Urnik UC, Menjave in odsotnosti.`;

export function StatusBadge({ status }: { status: RequestStatus }) {
  return <span className={`badge req-status ${STATUS_CLASS[status]}`}>{REQUEST_STATUS_LABEL[status]}</span>;
}

const TEXT: Record<RequestScope, { title: string; add: string; intro: string; none: string }> = {
  absence: {
    title: 'Odsotnosti', add: '＋ Nova odsotnost',
    intro: 'Dopust, nega otroka in izobraževanje. Ko administrator potrdi, se odsotnost sama vpiše v urnik, tvoje izmene v tem času pa se sprostijo. Bolniško javiš v pogledu Bolniška.',
    none: 'Nimaš še nobene prošnje za odsotnost.',
  },
  wish: {
    title: 'Prošnja po roku', add: '＋ Prošnja po roku',
    intro: 'Je rok za želje že mimo? Tukaj lahko še prosiš za izmeno ali sporočiš, da te kak dan ni. Velja šele, ko administrator potrdi.',
    none: 'Nimaš prošenj po roku.',
  },
};

/** `absence` lives in Menjave in odsotnosti (the administrator decides about every request there), `wish` in Moje želje. */
export function RequestsPanel({ scope }: { scope: RequestScope }) {
  const { person, isAdmin } = useSession();
  const requests = useTable('requests');
  const persons = useTable('persons');
  const queue = isAdmin && scope === 'absence';
  const [view, setView] = useState<'open' | 'all' | 'mine'>(queue ? 'open' : 'mine');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | ''>('');
  const [editing, setEditing] = useState<StaffRequest | 'new' | null>(null);
  const [msg, setMsg] = useState<Result | null>(null);
  const nameOf = useMemo(() => new Map(persons.map((p) => [p.id, p.displayName])), [persons]);
  if (!person) return null;
  const t = TEXT[scope];
  const kinds = REQUEST_KINDS[scope];
  const mine = requests.filter((r) => r.personId === person.id && kinds.includes(r.type));
  const waiting = requests.filter((r) => isOpen(r) && r.personId !== person.id);
  const base = view === 'mine' || !queue ? mine : view === 'open' ? waiting : requests.filter((r) => r.status !== 'draft' || r.personId === person.id);
  const list = base.filter((r) => !statusFilter || r.status === statusFilter).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const done = (r: Result) => { setMsg(r); if (r.ok) setEditing(null); };

  return (
    <div className="req" data-scope={scope}>
      <div className="row req-head">
        <h3>{t.title}</h3>
        {editing === null && <button type="button" className="pri" onClick={() => { setEditing('new'); setMsg(null); }}>{t.add}</button>}
      </div>
      <p className="note">{t.intro}</p>
      {msg && <p className={msg.ok ? 'req-ok' : 'auth-error'} role={msg.ok ? 'status' : 'alert'}>{msg.message}</p>}

      {editing !== null && <RequestForm key={editing === 'new' ? 'new' : editing.id} scope={scope} initial={editing === 'new' ? null : editing} personId={person.id} onDone={done} onCancel={() => setEditing(null)} />}

      {queue && (
        <div className="row req-filters">
          <div className="seg" role="group" aria-label="Katere prošnje">
            <button type="button" className={view === 'open' ? 'active' : ''} aria-pressed={view === 'open'} onClick={() => setView('open')}>Za obravnavo ({waiting.length})</button>
            <button type="button" className={view === 'all' ? 'active' : ''} aria-pressed={view === 'all'} onClick={() => setView('all')}>Vse</button>
            <button type="button" className={view === 'mine' ? 'active' : ''} aria-pressed={view === 'mine'} onClick={() => setView('mine')}>Moje ({mine.length})</button>
          </div>
          <label>Stanje <select className="small" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as RequestStatus | '')}><option value="">Vsa</option>{(Object.keys(REQUEST_STATUS_LABEL) as RequestStatus[]).map((x) => <option key={x} value={x}>{REQUEST_STATUS_LABEL[x]}</option>)}</select></label>
        </div>
      )}

      {list.length === 0 ? (
        (scope === 'absence' || editing === null) && <p className="placeholder">{queue && view === 'open' ? 'Nobena prošnja ne čaka na obravnavo.' : queue && view === 'all' ? 'Ni prošenj za izbrani filter.' : t.none}</p>
      ) : (
        <ul className="req-list">
          {list.map((r) => (
            <RequestCard key={r.id} r={r} name={nameOf.get(r.personId) ?? r.personId} own={r.personId === person.id} admin={isAdmin} adminId={person.id}
              onEdit={() => { setEditing(r); setMsg(null); }} onResult={setMsg} deciderName={r.decidedBy ? nameOf.get(r.decidedBy) : undefined} />
          ))}
        </ul>
      )}
    </div>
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
          {r.status === 'submitted' && <ShareButton route="odsotnosti" text={shareText(r)} />}
        </div>
      )}
      {admin && own && isOpen(r) && r.status !== 'draft' && (
        <p className="note req-warn" role="note">Svoje zahteve ne moreš potrditi sam(a): počakaj na drugega administratorja ali vodjo UC.</p>
      )}
      {canDecide && (
        <div className="req-decide">
          {(() => {
            const hit = shiftsInPeriod(r);
            if (!hit.length) return null;
            // Leave is never entered on a weekend or holiday, so a shift on such a day stays (the person must be moved by hand).
            const stays = r.type === 'leave' ? hit.filter((a) => leaveBlockAuto(a.date)) : [];
            const freed = hit.filter((a) => !stays.includes(a));
            const list = (xs: typeof hit) => xs.map((a) => `${a.code} ${formatDate(a.date)}`).join(', ');
            return (
              <p className="note req-warn" role="note">
                V tem času ima že objavljene izmene: {list(hit)}.
                {freed.length > 0 && ` Ob potrditvi se sprostijo in čakajo na zamenjavo: ${list(freed)}.`}
                {stays.length > 0 && ` Izmene na vikendu ali prazniku (${list(stays)}) ostanejo, ker dopust ni mogoč na ta dan: premakni ali zamenjaj jih ročno.`}
              </p>
            );
          })()}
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

function RequestForm({ scope, initial, personId, onDone, onCancel }: { scope: RequestScope; initial: StaffRequest | null; personId: string; onDone: (r: Result) => void; onCancel: () => void }) {
  const types = useTable('shiftTypes');
  const today = getToday();
  const [d, setD] = useState<RequestDraft>(() => initial
    ? { type: initial.type, from: initial.from, to: initial.to, description: initial.description, shiftCode: initial.shiftCode, hours: initial.hours, attachmentName: initial.attachmentName, attachmentData: initial.attachmentData }
    : { type: REQUEST_KINDS[scope][0], from: '', to: '', description: '' });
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
    if (file.size > MAX_ATTACHMENT_BYTES) { setFileError('Priloga je lahko velika največ 1 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => upd({ attachmentName: file.name, attachmentData: String(reader.result) });
    reader.readAsDataURL(file);
  };
  const shiftCodes = types.filter((t) => t.kind === 'shift');
  return (
    <form className="panel req-form" onSubmit={(e) => { e.preventDefault(); submit(true); }} noValidate>
      <h4>{initial ? 'Uredi prošnjo' : scope === 'wish' ? 'Nova prošnja po roku' : 'Nova odsotnost'}</h4>
      <Field label="Vrsta" error={errors.type}>
        {(p) => <select {...p} name="type" value={d.type} onChange={(e) => { upd({ type: e.target.value as RequestType }); setErrors({}); }}>{[...new Set([...REQUEST_KINDS[scope], d.type])].map((t) => <option key={t} value={t}>{REQUEST_TYPE_LABEL[t]}</option>)}</select>}
      </Field>
      <p className="note req-effect">{REQUEST_EFFECT[d.type]}</p>
      <>
          <div className="auth-grid2">
            <Field label={d.type === 'hours' ? 'Datum' : 'Od'} error={errors.from}>{(p) => <input {...p} name="from" type="date" value={d.from} onChange={(e) => upd({ from: e.target.value, to: d.to < e.target.value || d.type === 'hours' ? e.target.value : d.to })} />}</Field>
            {d.type !== 'hours' && <Field label="Do" error={errors.to}>{(p) => <input {...p} name="to" type="date" value={d.to} min={d.from || today} onChange={(e) => upd({ to: e.target.value })} />}</Field>}
            {d.type === 'leave' && <p className="note">Sobote, nedelje in prazniki v obdobju se preskočijo (ne štejejo kot dopust).</p>}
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
            <button type="submit" className="pri">Oddaj prošnjo</button>
            <button type="button" onClick={() => submit(false)}>Shrani osnutek</button>
            <button type="button" className="auth-ghost" onClick={onCancel}>Prekliči urejanje</button>
          </div>
      </>
    </form>
  );
}
