// Chat under a published schedule: comments, answers and emoji reactions (to the schedule and to each comment).
// Data: table `scheduleChat` (see ChatItem). Everybody reads, everybody writes as themselves.
import { useMemo, useState } from 'react';
import { useSession } from '@/auth/session';
import { db, newId, useTable } from '@/data/db';
import { nowIso } from '@/domain/clock';
import { ago, canDelete, CHAT_EMOJI, cleanComment, commentsOf, MAX_COMMENT, reactionId, reactionsFor } from '@/domain/chat';
import type { ChatItem } from '@/domain/types';
import { Avatar } from '@/ui/Avatar';

export function ScheduleChat({ scope, title }: { scope: string; title: string }) {
  const { person, isAdmin } = useSession();
  const me = person?.id;
  const items = useTable('scheduleChat');
  const persons = useTable('persons');
  const mine = useMemo(() => items.filter((i) => i.scope === scope), [items, scope]);
  const byId = useMemo(() => new Map(persons.map((p) => [p.id, p])), [persons]);
  const nameOf = (id: string) => byId.get(id)?.displayName ?? 'Neznan';
  const comments = commentsOf(mine, scope);
  const roots = comments.filter((c) => !c.replyTo || !comments.some((x) => x.id === c.replyTo));
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); // comment (or scope) whose emoji picker is open
  const now = nowIso();

  function toggle(targetId: string, emoji: string) {
    if (!me) return;
    const id = reactionId(targetId, emoji, me);
    if (mine.some((i) => i.id === id)) db.remove('scheduleChat', id);
    else db.upsert('scheduleChat', { id, kind: 'reaction', scope, personId: me, createdAt: nowIso(), targetId, emoji });
    setOpen(null);
  }
  function send() {
    const t = cleanComment(text);
    if (!t || !me) return;
    db.upsert('scheduleChat', { id: newId('cm'), kind: 'comment', scope, personId: me, createdAt: nowIso(), text: t, ...(replyTo ? { replyTo } : {}) });
    setText(''); setReplyTo(null);
  }
  function remove(c: ChatItem) {
    // The comment goes with its reactions; answers stay as comments of their own.
    db.remove('scheduleChat', c.id, ...mine.filter((i) => i.kind === 'reaction' && i.targetId === c.id).map((i) => i.id));
  }

  const Reactions = ({ target }: { target: string }) => {
    const rs = reactionsFor(mine, target, me, nameOf);
    return (
      <div className="chat-rx">
        {rs.map((r) => (
          <button key={r.emoji} type="button" className={`chat-chip ${r.mine ? 'on' : ''}`} aria-pressed={r.mine} title={r.names.join(', ')} onClick={() => toggle(target, r.emoji)}>
            <span aria-hidden>{r.emoji}</span> {r.count}
          </button>
        ))}
        {me && (
          <span className="chat-add">
            <button type="button" className="chat-chip" aria-expanded={open === target} aria-label="Dodaj reakcijo" onClick={() => setOpen(open === target ? null : target)}>☺ +</button>
            {open === target && (
              <span className="chat-pick" role="group" aria-label="Izberi emoji">
                {CHAT_EMOJI.map((e) => <button key={e} type="button" aria-label={`Reakcija ${e}`} onClick={() => toggle(target, e)}>{e}</button>)}
              </span>
            )}
          </span>
        )}
      </div>
    );
  };

  const Comment = ({ c, depth }: { c: ChatItem; depth: number }) => {
    const p = byId.get(c.personId);
    const answers = comments.filter((x) => x.replyTo === c.id);
    return (
      <li className={`chat-item ${depth ? 'reply' : ''}`}>
        <div className="chat-row">
          {p ? <Avatar person={p} size={32} /> : <span className="avatar" style={{ width: 32, height: 32 }} aria-hidden />}
          <div className="chat-body">
            <div className="chat-meta"><b>{nameOf(c.personId)}</b> <span className="note">{ago(c.createdAt, now)}</span></div>
            <p className="chat-text">{c.text}</p>
            <Reactions target={c.id} />
            <div className="chat-acts">
              {me && depth === 0 && <button type="button" className="linkish" onClick={() => setReplyTo(replyTo === c.id ? null : c.id)}>Odgovori</button>}
              {canDelete(c, me, isAdmin) && <button type="button" className="linkish" onClick={() => remove(c)}>Izbriši</button>}
            </div>
          </div>
        </div>
        {answers.length > 0 && <ul className="chat-list">{answers.map((a) => <Comment key={a.id} c={a} depth={1} />)}</ul>}
      </li>
    );
  };

  const replying = replyTo ? comments.find((c) => c.id === replyTo) : null;
  return (
    <section className="chat" aria-label={`Klepet: ${title}`}>
      <h3>Klepet pod urnikom</h3>
      <p className="note">Komentarji in odzivi na urnik: {title}. Vidijo jih vsi zaposleni.</p>
      <Reactions target={scope} />
      {roots.length === 0 ? <p className="note">Še ni komentarjev. Napiši prvega.</p> : <ul className="chat-list">{roots.map((c) => <Comment key={c.id} c={c} depth={0} />)}</ul>}
      {me ? (
        <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {replying && <p className="note">Odgovor za {nameOf(replying.personId)}. <button type="button" className="linkish" onClick={() => setReplyTo(null)}>Prekliči</button></p>}
          <label className="sr-only" htmlFor="chat-text">Komentar</label>
          <textarea id="chat-text" value={text} maxLength={MAX_COMMENT} rows={2} placeholder="Napiši komentar …" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
          <div className="chat-send"><span className="note">{text.length}/{MAX_COMMENT}</span><button type="submit" className="pri" disabled={!cleanComment(text)}>Pošlji</button></div>
        </form>
      ) : <p className="note">Za komentiranje se prijavi.</p>}
    </section>
  );
}
