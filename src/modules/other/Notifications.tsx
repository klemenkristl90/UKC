// In-app notifications: bell in the header and the full list. Other modules only write rows to `notifications`.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { useTable } from '@/data/db';
import type { AppNotification } from '@/domain/types';
import { navigate } from '@/ui/router';
import { markAllRead, markRead } from './actions';
import { Empty, timeLabel } from './ui';

function useMyNotifications(): AppNotification[] {
  const { person } = useSession();
  const all = useTable('notifications');
  return useMemo(
    () => all.filter((n) => n.personId === person?.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [all, person],
  );
}

function Item({ n, onOpen }: { n: AppNotification; onOpen?: () => void }) {
  const open = () => {
    markRead(n.id);
    if (n.link) navigate(n.link);
    onOpen?.();
  };
  return (
    <li className={n.read ? '' : 'ot-unread'}>
      <button type="button" className="ot-ntf" onClick={open}>
        <span className="ot-dot" aria-hidden="true" />
        <span>
          <span className="ot-ntf-text">{!n.read && <span className="ot-sr">Neprebrano: </span>}{n.text}</span>
          <span className="note">{timeLabel(n.createdAt)}{n.link ? ' · odpri' : ''}</span>
        </span>
      </button>
    </li>
  );
}

/** Header widget: bell with the unread count and a dropdown with the latest notifications. */
export function Bell() {
  const { person } = useSession();
  const list = useMyNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = list.filter((n) => !n.read).length;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [open]);
  if (!person) return null;
  return (
    <div className="ot-bell" ref={ref}>
      <button type="button" className="ot-bell-btn" aria-haspopup="true" aria-expanded={open}
        aria-label={unread ? `Obvestila, ${unread} neprebranih` : 'Obvestila, ni neprebranih'} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
          <path d="M6 17V10a6 6 0 0 1 12 0v7M4 17h16M10 20.5h4" />
        </svg>
        {unread > 0 && <span className="ot-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="ot-pop" role="region" aria-label="Obvestila">
          <div className="row ot-between">
            <b>Obvestila</b>
            <button type="button" className="small" disabled={!unread} onClick={() => markAllRead(person.id)}>Označi vse kot prebrano</button>
          </div>
          {list.length === 0 ? <Empty>Ni obvestil.</Empty> : (
            <ul className="ot-ntf-list">{list.slice(0, 8).map((n) => <Item key={n.id} n={n} onOpen={() => setOpen(false)} />)}</ul>
          )}
          <a href="#obvestila" className="ot-link" onClick={() => setOpen(false)}>Vsa obvestila ({list.length})</a>
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  const { person } = useSession();
  const list = useMyNotifications();
  const [onlyUnread, setOnlyUnread] = useState(false);
  if (!person) return <section><h2>Obvestila</h2><Empty>Za obvestila se prijavi.</Empty></section>;
  const unread = list.filter((n) => !n.read).length;
  const rows = onlyUnread ? list.filter((n) => !n.read) : list;
  return (
    <section className="ot ot-narrow">
      <h2>Obvestila</h2>
      <p className="note">
        Demo: obvestila so samo v aplikaciji. Potisna obvestila na telefon (push) in e-pošta še niso vključeni.
      </p>
      <div className="row ot-between">
        <label className="ot-check"><input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> Samo neprebrana ({unread})</label>
        <button type="button" disabled={!unread} onClick={() => markAllRead(person.id)}>Označi vse kot prebrano</button>
      </div>
      {rows.length === 0 ? <Empty>{onlyUnread ? 'Vse je prebrano.' : 'Ni obvestil.'}</Empty> : (
        <ul className="ot-ntf-list">{rows.map((n) => <Item key={n.id} n={n} />)}</ul>
      )}
    </section>
  );
}
