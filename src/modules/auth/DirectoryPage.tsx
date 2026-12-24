// Imenik: contact data of colleagues. Phone and e-mail only for people who share them (default), always for the admin.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { CATEGORY_LABELS } from '@/domain/accounts';
import { canSeeContact } from '@/domain/permissions';
import { isRostered } from '@/domain/persons';
import type { Person, PersonCategory } from '@/domain/types';
import { copyText } from '@/modules/exports/lib/download';
import { Avatar } from '@/ui/Avatar';

const collator = new Intl.Collator('sl');

function ContactLine({ kind, value }: { kind: 'tel' | 'mailto'; value: string }) {
  const [note, setNote] = useState('');
  const copy = async () => {
    const res = await copyText(value, kind === 'tel' ? 'telefonsko številko' : 'e-naslov');
    setNote(res.ok ? 'Kopirano.' : 'Kopiranje ni uspelo.');
    setTimeout(() => setNote(''), 2500);
  };
  return (
    <div className="dir-line">
      <span className="dir-kind">{kind === 'tel' ? 'Telefon' : 'E-pošta'}</span>
      <a href={`${kind}:${kind === 'tel' ? value.replace(/[^\d+]/g, '') : value}`}>{value}</a>
      <button type="button" className="small" onClick={copy} aria-label={`Kopiraj ${kind === 'tel' ? 'telefon' : 'e-naslov'}`}>Kopiraj</button>
      {note && <span className="note" role="status">{note}</span>}
    </div>
  );
}

function Card({ p, units, seeContact, viewerIsAdmin, me }: { p: Person; units: string; seeContact: boolean; viewerIsAdmin: boolean; me: boolean }) {
  const hiddenForOthers = p.shareContact === false;
  return (
    <li className="dir-card">
      <Avatar person={p} size={52} />
      <div className="dir-body">
        <div className="dir-name"><b>{p.displayName}</b>{me && <span className="badge">jaz</span>}</div>
        <div className="note">{p.title || CATEGORY_LABELS[p.category]}{p.title ? ` · ${CATEGORY_LABELS[p.category]}` : ''}</div>
        <div className="note">{units}</div>
        {seeContact ? (
          <div className="dir-contact">
            {p.phone ? <ContactLine kind="tel" value={p.phone} /> : <div className="note">Telefon ni vpisan.</div>}
            <ContactLine kind="mailto" value={p.email} />
            {hiddenForOthers && <div className="note dir-hidden">{me ? 'Drugi tega ne vidijo.' : viewerIsAdmin ? 'Skrito drugim zaposlenim, vidiš kot admin.' : ''}</div>}
          </div>
        ) : <div className="dir-contact note">Kontakt ni deljen.</div>}
      </div>
    </li>
  );
}

const TOP: [NonNullable<Person['orgRole']>, string][] = [['head', 'Vodja urgence'], ['deputy', 'Pomočnik vodje urgence'], ['scheduler', 'Urniki']];
const GROUPS: [string, PersonCategory[]][] = [
  ['Specialisti', ['specialist']],
  ['Specializanti', ['specializant', 'sekundarij']],
  ['Pripravniki', ['pripravnik']],
  ['Gostujoči', ['rotating_specializant', 'guest']],
];

/** Directory of the emergency centre (leadership on top, then the groups; not a reporting hierarchy). Opens on request from the team schedule. */
export function DirectoryPage() {
  const { person: meP, isAdmin } = useSession();
  const persons = useTable('persons');
  const unitsT = useTable('units');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'tree' | 'list'>('tree');
  const needle = q.trim().toLowerCase();
  const all = useMemo(() => persons.filter(isRostered).concat(persons.filter((p) => !isRostered(p) && p.orgRole)), [persons]);
  const match = (p: Person) => !needle || `${p.displayName} ${p.title ?? ''}`.toLowerCase().includes(needle);
  const unitNames = (p: Person) => p.units.map((u) => unitsT.find((x) => x.id === u)?.name ?? u).join(', ') || 'brez enote';
  const card = (p: Person) => <Card key={p.id} p={p} units={unitNames(p)} seeContact={canSeeContact(isAdmin, meP?.id, p)} viewerIsAdmin={isAdmin} me={p.id === meP?.id} />;
  const top = TOP.map(([role, label]) => ({ role, label, people: all.filter((p) => p.orgRole === role && match(p)).sort((a, b) => collator.compare(a.displayName, b.displayName)) })).filter((t) => t.people.length);
  const groups = GROUPS.map(([label, cats]) => ({ label, people: all.filter((p) => !p.orgRole && cats.includes(p.category) && match(p)).sort((a, b) => collator.compare(a.displayName, b.displayName)) })).filter((g) => g.people.length);
  const total = top.reduce((n, t) => n + t.people.length, 0) + groups.reduce((n, g) => n + g.people.length, 0);

  return (
    <section className="dir">
      <p className="dir-back"><a href="#uradni-urnik">‹ Uradni urnik</a></p>
      <h2>Imenik</h2>
      <p className="note">Telefon in e-naslov vidiš samo pri kolegih, ki ju delijo. Svojo izbiro spremeniš v <a href="#profil">profilu</a>.</p>
      <div className="dir-bar">
        <label className="dir-search">
          <span className="sch-vh">Išči po imenu</span>
          <input type="search" placeholder="Išči po imenu ali nazivu …" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="seg" role="radiogroup" aria-label="Prikaz">
          <button type="button" role="radio" aria-checked={view === 'tree'} className={view === 'tree' ? 'active' : ''} onClick={() => setView('tree')}>Hierarhija</button>
          <button type="button" role="radio" aria-checked={view === 'list'} className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>Po abecedi</button>
        </div>
        <span className="note" role="status">{total} {total === 1 ? 'oseba' : 'oseb'}</span>
      </div>
      {total === 0 ? <p className="placeholder">Ni zadetkov.</p> : view === 'list' ? (
        <ul className="dir-list org-flat">{all.filter(match).sort((a, b) => collator.compare(a.lastName === a.displayName ? a.displayName : `${a.lastName} ${a.firstName}`, b.lastName === b.displayName ? b.displayName : `${b.lastName} ${b.firstName}`) || collator.compare(a.displayName, b.displayName)).map(card)}</ul>
      ) : (
        <div className="org">
          {top.map((t, i) => (
            <div key={t.role} className={`org-tier ${i < top.length - 1 || groups.length ? 'org-link' : ''}`}>
              <h3 className="org-label">{t.label}</h3>
              <ul className="dir-list org-top">{t.people.map(card)}</ul>
            </div>
          ))}
          <div className="org-groups">
            {groups.map((g) => (
              <details key={g.label} className="org-group org-branch" open={!!needle || g.label === 'Specialisti'}>
                <summary><span>{g.label}</span><span className="badge">{g.people.length}</span></summary>
                <ul className="dir-list">{g.people.map(card)}</ul>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
