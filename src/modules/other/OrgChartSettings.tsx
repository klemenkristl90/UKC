// Settings > Organigram: the schedule head arranges who reports to whom. Drag and drop with pointer events (works with a
// finger too), plus the same moves without dragging: "Premakni pod…" with a picker, and the keyboard on the handle.
import { useMemo, useRef, useState } from 'react';
import { db, useTable } from '@/data/db';
import { buildOrgTree, flattenOrg, moveInOrg, possibleParents, type OrgNode } from '@/domain/orgChart';
import type { Person } from '@/domain/types';
import { log, type Result } from './actions';
import { Feedback } from './ui';

type Drop = { id: string; where: 'before' | 'into' | 'after' } | { id: 'root'; where: 'into' };

export function OrgChartSettings({ actor }: { actor: string }) {
  const persons = useTable('persons');
  const tree = useMemo(() => buildOrgTree(persons), [persons]);
  const flat = useMemo(() => flattenOrg(tree), [tree]);
  const [result, setResult] = useState<Result | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const dropRef = useRef<Drop | null>(null);
  const name = (id: string) => persons.find((p) => p.id === id)?.displayName ?? id;

  const apply = (id: string, parentId: string | null, index?: number) => {
    const r = moveInOrg(persons, id, parentId, index);
    if ('error' in r) { setResult({ ok: false, message: `Premik ni mogoč: ${r.error}` }); return false; }
    if (!r.changes.length) { setResult({ ok: true, message: 'Oseba je že na tem mestu.' }); return true; }
    db.upsert('persons', ...r.changes);
    log(actor, 'settings.org.move', `${name(id)} → ${parentId ? name(parentId) : 'brez nadrejenega'}`);
    setResult({ ok: true, message: `${name(id)}: ${parentId ? `zdaj pod osebo ${name(parentId)}` : 'zdaj na vrhu'}.` });
    return true;
  };
  const siblingsOf = (p: Person) => flat.filter((r) => (r.person.orgParentId ?? null) === (p.orgParentId ?? null) && r.person.id !== p.id).map((r) => r.person);
  /** Position of `target` among its siblings once the dragged person is taken out. */
  const place = (id: string, d: Drop) => {
    if (d.id === 'root') return apply(id, null);
    const t = persons.find((p) => p.id === d.id);
    if (!t) return false;
    if (d.where === 'into') return apply(id, t.id);
    const parent = flat.find((r) => r.person.id === t.id) ? (t.orgParentId && flat.some((r) => r.person.id === t.orgParentId) ? t.orgParentId : null) : null;
    const sibs = flat.filter((r) => (parent ? r.person.orgParentId === parent : !r.person.orgParentId || !flat.some((x) => x.person.id === r.person.orgParentId)) && r.person.id !== id).map((r) => r.person.id);
    const at = sibs.indexOf(t.id);
    return apply(id, parent, d.where === 'before' ? at : at + 1);
  };

  const hitTest = (x: number, y: number): Drop | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-org-id],[data-org-root]');
    if (!el) return null;
    if (el.dataset.orgRoot) return { id: 'root', where: 'into' };
    const rect = el.getBoundingClientRect();
    const f = (y - rect.top) / Math.max(1, rect.height);
    return { id: el.dataset.orgId!, where: f < 0.25 ? 'before' : f > 0.75 ? 'after' : 'into' };
  };
  const onDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragId(id); setResult(null);
  };
  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragId) return;
    const d = hitTest(e.clientX, e.clientY);
    dropRef.current = d; setDrop(d);
  };
  const onUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragId) return;
    const d = hitTest(e.clientX, e.clientY) ?? dropRef.current;
    const id = dragId;
    setDragId(null); setDrop(null); dropRef.current = null;
    if (d && !(d.id === id)) place(id, d);
  };
  const onKey = (e: React.KeyboardEvent, p: Person) => {
    const sibs = siblingsOf(p);
    const all = [...sibs, p].sort((a, b) => flat.findIndex((r) => r.person.id === a.id) - flat.findIndex((r) => r.person.id === b.id));
    const i = all.findIndex((s) => s.id === p.id);
    const parent = p.orgParentId && flat.some((r) => r.person.id === p.orgParentId) ? persons.find((x) => x.id === p.orgParentId) : undefined;
    if (e.key === 'ArrowUp' && i > 0) apply(p.id, parent?.id ?? null, i - 1);
    else if (e.key === 'ArrowDown' && i < all.length - 1) apply(p.id, parent?.id ?? null, i + 1);
    else if (e.key === 'ArrowRight' && i > 0) apply(p.id, all[i - 1].id);
    else if (e.key === 'ArrowLeft' && parent) { const gp = parent.orgParentId && flat.some((r) => r.person.id === parent.orgParentId) ? parent.orgParentId : null; apply(p.id, gp); }
    else return;
    e.preventDefault();
  };
  const openPicker = (p: Person) => { setPicker(p.id); setPick(p.orgParentId ?? ''); setResult(null); };
  const confirmPick = (p: Person) => { if (apply(p.id, pick || null)) setPicker(null); };

  const row = (n: OrgNode, depth: number): React.ReactNode => {
    const p = n.person;
    const cls = ['org-edit-row', dragId === p.id ? 'dragging' : '', drop?.id === p.id ? `drop-${drop.where}` : ''].join(' ');
    return (
      <li key={p.id} role="treeitem" aria-level={depth + 1} aria-expanded={n.children.length ? true : undefined}>
        <div className={cls} data-org-id={p.id}>
          <button type="button" className="org-handle" aria-label={`Povleci osebo ${p.displayName}. Puščice: gor, dol, desno (pod prejšnjega), levo (eno raven više)`} title="Povleci"
            onPointerDown={(e) => onDown(e, p.id)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setDragId(null); setDrop(null); }} onKeyDown={(e) => onKey(e, p)}>⠿</button>
          <span className="org-edit-name"><b>{p.displayName}</b>{!p.orgParentId && <span className="badge">vrh</span>}</span>
          <button type="button" className="small" onClick={() => (picker === p.id ? setPicker(null) : openPicker(p))} aria-expanded={picker === p.id}>Premakni pod …</button>
        </div>
        {picker === p.id && (
          <div className="org-picker" role="group" aria-label={`Premakni osebo ${p.displayName}`}>
            <label className="ot-field"><span className="ot-label">Nova nadrejena oseba</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Brez nadrejenega (na vrh)</option>
                {possibleParents(persons, p.id).map((q) => <option key={q.id} value={q.id}>{q.displayName}</option>)}
              </select>
            </label>
            <div className="row"><button type="button" className="pri" onClick={() => confirmPick(p)}>Premakni</button><button type="button" onClick={() => setPicker(null)}>Prekliči</button></div>
          </div>
        )}
        {n.children.length > 0 && <ul role="group" className="org-edit-children">{n.children.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="org-edit">
      <p className="note">Hierarhijo organigrama ureja samo Vodja urnika. Osebo povleci na drugo osebo (postane njen podrejeni) ali na rob vrstice (vrstni red); na telefonu uporabi gumb »Premakni pod …«. Ostali organigram samo gledajo v Imeniku.</p>
      <div className={`org-root-zone${drop?.id === 'root' ? ' drop-into' : ''}`} data-org-root="1">Spusti sem: oseba brez nadrejenega (na vrh)</div>
      <Feedback result={result} />
      {tree.length === 0 ? <p className="note">V organigramu še ni oseb.</p> : <ul role="tree" aria-label="Organigram" className="org-edit-tree">{tree.map((n) => row(n, 0))}</ul>}
    </div>
  );
}
