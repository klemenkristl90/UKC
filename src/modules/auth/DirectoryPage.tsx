// Imenik: contact data of colleagues. Phone and e-mail only for people who share them (default), always for the admin.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { CATEGORIES, CATEGORY_LABELS, PREFERRED_CONTACT_LABELS } from '@/domain/accounts';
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
            {p.preferredContact && <div className="note">Najraje: {PREFERRED_CONTACT_LABELS[p.preferredContact].toLowerCase()}</div>}
            {hiddenForOthers && <div className="note dir-hidden">{me ? 'Drugi tega ne vidijo.' : viewerIsAdmin ? 'Skrito drugim zaposlenim, vidiš kot admin.' : ''}</div>}
          </div>
        ) : <div className="dir-contact note">Kontakt ni deljen.</div>}
      </div>
    </li>
  );
}

export function DirectoryPage() {
  const { person: meP, isAdmin } = useSession();
  const persons = useTable('persons');
  const unitsT = useTable('units');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<PersonCategory | ''>('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return persons.filter(isRostered)
      .filter((p) => (!cat || p.category === cat) && (!needle || `${p.displayName} ${p.title ?? ''}`.toLowerCase().includes(needle)))
      .sort((a, b) => collator.compare(a.displayName, b.displayName));
  }, [persons, q, cat]);
  const unitNames = (p: Person) => p.units.map((u) => unitsT.find((x) => x.id === u)?.name ?? u).join(', ') || 'brez enote';
  const present = useMemo(() => CATEGORIES.filter((c) => persons.some((p) => isRostered(p) && p.category === c)), [persons]);

  return (
    <section className="dir">
      <h2>Imenik</h2>
      <p className="note">Telefon in e-naslov vidiš samo pri kolegih, ki ju delijo. Svojo izbiro spremeniš v <a href="#profil">profilu</a>.</p>
      <div className="dir-bar">
        <label className="dir-search">
          <span className="sch-vh">Išči po imenu</span>
          <input type="search" placeholder="Išči po imenu ali nazivu …" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          <span className="sch-vh">Kategorija</span>
          <select value={cat} onChange={(e) => setCat(e.target.value as PersonCategory | '')} aria-label="Kategorija">
            <option value="">Vse kategorije</option>
            {present.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </label>
        <span className="note" role="status">{list.length} {list.length === 1 ? 'oseba' : 'oseb'}</span>
      </div>
      {list.length === 0 ? <p className="placeholder">Ni zadetkov.</p> : (
        <ul className="dir-list">
          {list.map((p) => <Card key={p.id} p={p} units={unitNames(p)} seeContact={canSeeContact(isAdmin, meP?.id, p)} viewerIsAdmin={isAdmin} me={p.id === meP?.id} />)}
        </ul>
      )}
    </section>
  );
}
