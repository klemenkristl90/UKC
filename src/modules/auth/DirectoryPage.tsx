// Imenik: contact data of colleagues. Phone and e-mail only for people who share them (default), always for the admin.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import { CATEGORIES, CATEGORY_LABELS } from '@/domain/accounts';
import { canSeeContact } from '@/domain/permissions';
import { buildDirectory } from '@/domain/directory';
import { buildOrgTree, hasOrgData, type OrgNode } from '@/domain/orgChart';
import type { Person, PersonCategory } from '@/domain/types';
import { copyText } from '@/modules/exports/lib/download';
import { Avatar } from '@/ui/Avatar';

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

function Card({ p, units, mentor, seeContact, viewerIsAdmin, me }: { p: Person; units: string; mentor?: string; seeContact: boolean; viewerIsAdmin: boolean; me: boolean }) {
  const hiddenForOthers = p.shareContact === false;
  return (
    <li className="dir-card">
      <Avatar person={p} size={52} />
      <div className="dir-body">
        <div className="dir-name"><b>{p.displayName}</b>{me && <span className="badge">jaz</span>}</div>
        <div className="note">{p.title || CATEGORY_LABELS[p.category]}{p.title ? ` · ${CATEGORY_LABELS[p.category]}` : ''}</div>
        <div className="note">{units}</div>
        {mentor && <div className="note">Mentor: {mentor}</div>}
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

/** Directory of the emergency centre (leadership on top, then the groups; not a reporting hierarchy). Opens on request from the team schedule. */
export function DirectoryPage() {
  const { person: meP, isAdmin } = useSession();
  const persons = useTable('persons');
  const unitsT = useTable('units');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<PersonCategory | ''>('');
  const [view, setView] = useState<'org' | 'tree' | 'list' | null>(null);
  const orgOn = hasOrgData(persons);
  const mode = view ?? (orgOn ? 'org' : 'tree');
  const needle = q.trim();
  const { top, groups, flat, total } = useMemo(() => buildDirectory(persons, q, cat), [persons, q, cat]);
  const orgTree = useMemo(() => buildOrgTree(persons, q, cat ? (p) => p.category === cat : undefined), [persons, q, cat]);
  const unitNames = (p: Person) => p.units.map((u) => unitsT.find((x) => x.id === u)?.name ?? u).join(', ') || 'brez enote';
  const mentorOf = (p: Person) => persons.find((x) => x.id === p.mentorId)?.displayName;
  const card = (p: Person) => <Card key={p.id} p={p} units={unitNames(p)} mentor={mentorOf(p)} seeContact={canSeeContact(isAdmin, meP?.id, p)} viewerIsAdmin={isAdmin} me={p.id === meP?.id} />;
  const filtered = !!needle || !!cat;
  const orgNode = (n: OrgNode, depth: number): React.ReactNode => (
    <li key={n.person.id} role="treeitem" aria-level={depth + 1}>
      {n.children.length ? (
        <details open={filtered || depth < 1}>
          <summary aria-label={`${n.person.displayName}, ${n.children.length} podrejenih`}><span className="org-sum"><b>{n.person.displayName}</b></span><span className="badge">{n.children.length}</span></summary>
          <ul className="dir-list">{card(n.person)}</ul>
          <ul role="group">{n.children.map((c) => orgNode(c, depth + 1))}</ul>
        </details>
      ) : <ul className="dir-list">{card(n.person)}</ul>}
    </li>
  );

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
        <label className="dir-filter">
          <span className="sch-vh">Kategorija</span>
          <select value={cat} onChange={(e) => setCat(e.target.value as PersonCategory | '')}>
            <option value="">Vse kategorije</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </label>
        <div className="seg" role="radiogroup" aria-label="Prikaz">
          {orgOn && <button type="button" role="radio" aria-checked={mode === 'org'} className={mode === 'org' ? 'active' : ''} onClick={() => setView('org')}>Organigram</button>}
          <button type="button" role="radio" aria-checked={mode === 'tree'} className={mode === 'tree' ? 'active' : ''} onClick={() => setView('tree')}>Po skupinah</button>
          <button type="button" role="radio" aria-checked={mode === 'list'} className={mode === 'list' ? 'active' : ''} onClick={() => setView('list')}>Po abecedi</button>
        </div>
        <span className="note" role="status">{total} {total === 1 ? 'oseba' : 'oseb'}</span>
      </div>
      {total === 0 ? (
        <div className="placeholder dir-empty">
          <p>{filtered ? 'Ni zadetkov za izbrani iskalni niz ali kategorijo.' : 'V imeniku še ni oseb.'}</p>
          {filtered && <button type="button" onClick={() => { setQ(''); setCat(''); }}>Počisti iskanje</button>}
        </div>
      ) : mode === 'org' ? (
        <div className="org-view" role="tree" aria-label="Organigram">
          <ul>{orgTree.map((n) => orgNode(n, 0))}</ul>
        </div>
      ) : mode === 'list' ? (
        <ul className="dir-list org-flat">{flat.map(card)}</ul>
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
              <details key={g.label} className="org-group org-branch" open={filtered || g.label === 'Specialisti'}>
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
