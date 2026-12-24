// Inbox: list of conversations, one conversation at a time, quick "write to Vodja urnika" and a recipient picker.
// Data: table `messages` (DirectMessage). The server returns only the signed-in person's own messages.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, newId, useTable } from '@/data/db';
import { nowIso } from '@/domain/clock';
import { CHAT_EMOJI } from '@/domain/chat';
import { cleanMessage, conversationsOf, MAX_MESSAGE, reactionChips, threadWith, toggleReaction } from '@/domain/messages';
import type { DirectMessage, Person } from '@/domain/types';
import { Avatar } from '@/ui/Avatar';
import { timeLabel } from '@/modules/other/ui';

export function MessagesPage() {
  const { person } = useSession();
  const me = person?.id;
  const items = useTable('messages');
  const persons = useTable('persons');
  const accounts = useTable('accounts');
  const [other, setOther] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [picker, setPicker] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const name = (id: string) => byId.get(id)?.displayName ?? 'Neznan';
  // Everybody with an active account can be written to (when the list of accounts is not known, every active person).
  const withAccount = useMemo(() => new Set(accounts.filter((a) => a.status === 'active').map((a) => a.personId)), [accounts]);
  const heads = useMemo(() => accounts.filter((a) => a.status === 'active' && a.roles.includes('superadmin') && a.personId !== me)
    .map((a) => byId.get(a.personId)).filter((p): p is Person => !!p), [accounts, byId, me]);
  const convs = useMemo(() => (me ? conversationsOf(items, me) : []), [items, me]);
  const thread = useMemo(() => (me && other ? threadWith(items, me, other) : []), [items, me, other]);
  const unreadInThread = thread.filter((m) => m.toId === me && !m.readAt);

  // Opening a conversation marks what was sent to me as read.
  useEffect(() => {
    if (unreadInThread.length) db.upsert('messages', ...unreadInThread.map((m) => ({ ...m, readAt: nowIso() })));
  }, [unreadInThread.length, other]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [thread.length, other]);

  if (!person || !me) return <section><h2>Sporočila</h2><p className="note">Za sporočila se prijavi.</p></section>;

  const needle = search.trim().toLowerCase();
  const found = needle
    ? persons.filter((p) => p.id !== me && p.active && (withAccount.size === 0 || withAccount.has(p.id)) && p.displayName.toLowerCase().includes(needle)).slice(0, 8)
    : [];
  const send = () => {
    const t = cleanMessage(text);
    if (!t || !other) return;
    db.upsert('messages', { id: newId('msg'), fromId: me, toId: other, text: t, createdAt: nowIso() });
    setText('');
  };
  const react = (m: DirectMessage, emoji: string) => {
    const reactions = toggleReaction(m, me, emoji);
    const { reactions: _old, ...rest } = m;
    db.upsert('messages', reactions ? { ...rest, reactions } : rest);
    setPicker(null);
  };
  const open = (id: string) => { setOther(id); setSearch(''); setText(''); };

  return (
    <section className={`msg ${other ? 'msg-open' : ''}`}>
      <h2>Sporočila</h2>
      <p className="note">Zasebno: sporočilo vidita samo pošiljatelj in prejemnik, nihče drug, tudi vodja urnika ne.</p>
      <div className="msg-grid">
        <aside className="msg-list panel" aria-label="Pogovori">
          {heads.length > 0 && (
            <div className="msg-quick">
              {heads.map((h) => (
                <button key={h.id} type="button" className="pri" onClick={() => open(h.id)}>Piši vodji urnika{heads.length > 1 ? `: ${h.displayName}` : ''}</button>
              ))}
            </div>
          )}
          <label className="msg-search">
            <span className="note">Novo sporočilo komurkoli</span>
            <input type="search" placeholder="Ime osebe …" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          {needle && (
            <ul className="msg-found" aria-label="Zadetki">
              {found.map((p) => (
                <li key={p.id}><button type="button" onClick={() => open(p.id)}><Avatar person={p} size={28} /><span>{p.displayName}</span></button></li>
              ))}
              {found.length === 0 && <li className="note">Ni zadetkov.</li>}
            </ul>
          )}
          <ul className="msg-convs">
            {convs.map((c) => (
              <li key={c.with}>
                <button type="button" className={c.with === other ? 'on' : ''} onClick={() => open(c.with)}>
                  {byId.get(c.with) ? <Avatar person={byId.get(c.with)!} size={36} /> : null}
                  <span className="msg-conv-text">
                    <b>{name(c.with)}</b>
                    <span className="note msg-snippet">{c.last.fromId === me ? 'Ti: ' : ''}{c.last.text}</span>
                  </span>
                  {c.unread > 0 && <span className="ot-count msg-count" aria-label={`${c.unread} neprebranih`}>{c.unread}</span>}
                </button>
              </li>
            ))}
            {convs.length === 0 && <li className="note">Še ni pogovorov.</li>}
          </ul>
        </aside>

        <div className="msg-thread panel" aria-label="Pogovor">
          {!other ? <p className="note">Izberi pogovor ali začni novega.</p> : (
            <>
              <div className="msg-head row">
                <button type="button" className="small msg-back" onClick={() => setOther(null)} aria-label="Nazaj na pogovore">‹ Nazaj</button>
                {byId.get(other) && <Avatar person={byId.get(other)!} size={36} />}
                <b>{name(other)}</b>
              </div>
              <ul className="msg-bubbles">
                {thread.map((m) => (
                  <li key={m.id} className={m.fromId === me ? 'mine' : 'theirs'}>
                    <span className="msg-text">{m.text}</span>
                    <span className="note">{timeLabel(m.createdAt)}{m.fromId === me && m.readAt ? ' · prebrano' : ''}</span>
                    <div className="chat-rx">
                      {reactionChips(m, me, CHAT_EMOJI).map((r) => (
                        <button key={r.emoji} type="button" className={`chat-chip ${r.mine ? 'on' : ''}`} aria-pressed={r.mine}
                          title={r.by.map(name).join(', ')} onClick={() => react(m, r.emoji)}><span aria-hidden>{r.emoji}</span> {r.count}</button>
                      ))}
                      <span className="chat-add">
                        <button type="button" className="chat-chip" aria-expanded={picker === m.id} aria-label="Dodaj reakcijo" onClick={() => setPicker(picker === m.id ? null : m.id)}>☺ +</button>
                        {picker === m.id && (
                          <span className="chat-pick" role="group" aria-label="Izberi emoji">
                            {CHAT_EMOJI.map((e) => <button key={e} type="button" aria-label={`Reakcija ${e}`} onClick={() => react(m, e)}>{e}</button>)}
                          </span>
                        )}
                      </span>
                    </div>
                  </li>
                ))}
                {thread.length === 0 && <li className="note">Napiši prvo sporočilo.</li>}
              </ul>
              <div ref={endRef} />
              <form className="msg-compose" onSubmit={(e) => { e.preventDefault(); send(); }}>
                <textarea rows={2} maxLength={MAX_MESSAGE} value={text} placeholder="Napiši sporočilo …" aria-label="Sporočilo"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
                <button type="submit" className="pri" disabled={!cleanMessage(text)}>Pošlji</button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
