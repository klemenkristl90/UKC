// Writes of the schedule editor: cell edits as undoable batches, version workflow, publishing.
import { audit, db, newId } from '@/data/db';
import type { Assignment, AppNotification, Person, ScheduleVersion, WorkPost, YearMonth } from '@/domain/types';
import { BOARDS, boardPersons, type Board, diffAssignments, diffPersons, latestPublished, nextVersionNumber } from '@/domain/schedule';
import { formatDate, formatMonth } from '@/domain/dates';
import { dueVersions } from '@/domain/publishShare';
import { nowIso } from './today';

/** One cell edit in grid terms. people: row = person, col = date, value = code. posts: row = date, col = post, value = personId. */
export interface CellEdit { rowId: string; colId: string; value: string | null; /** Confirmed although it goes against a wish. */ wishOverride?: Assignment['wishOverride'] }
export interface Change { before: Assignment | null; after: Assignment | null }
export type Batch = Change[];

export const cellKeyOf = (a: Pick<Assignment, 'personId' | 'date' | 'post'>, layout: 'people' | 'posts') =>
  layout === 'posts' ? `${a.date}|${a.post ?? ''}` : `${a.personId}|${a.date}`;

export function versionAssignments(versionId: string): Assignment[] {
  return db.list('assignments').filter((a) => a.versionId === versionId);
}

/** Turn cell edits into a batch of row changes. Locked cells are skipped. */
export function buildBatch(versionId: string, layout: 'people' | 'posts', edits: CellEdit[], posts: WorkPost[]): { batch: Batch; skippedLocked: number } {
  const current = new Map(versionAssignments(versionId).map((a) => [cellKeyOf(a, layout), a]));
  const batch: Batch = [];
  let skippedLocked = 0;
  const seen = new Set<string>();
  for (const e of edits) {
    const key = `${e.rowId}|${e.colId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const before = current.get(key) ?? null;
    const beforeValue = before ? (layout === 'posts' ? before.personId : before.code) : null;
    if (beforeValue === e.value) continue;
    if (before?.locked) { skippedLocked++; continue; }
    let after: Assignment | null = null;
    if (e.value !== null) {
      after = layout === 'posts'
        ? { id: before?.id ?? `as_${versionId}_${e.rowId}_${e.colId}`, versionId, personId: e.value, date: e.rowId, code: posts.find((p) => p.id === e.colId)?.code ?? 'PRD', post: e.colId, source: 'manual' }
        : { id: before?.id ?? `as_${versionId}_${e.rowId}_${e.colId}`, versionId, personId: e.rowId, date: e.colId, code: e.value, source: 'manual', ...(e.wishOverride ? { wishOverride: e.wishOverride } : {}) };
    }
    batch.push({ before, after });
  }
  return { batch, skippedLocked };
}

/** Toggle the lock on filled cells: lock all if any is unlocked, otherwise unlock all. */
export function buildLockBatch(versionId: string, layout: 'people' | 'posts', cells: { rowId: string; colId: string }[]): Batch {
  const current = new Map(versionAssignments(versionId).map((a) => [cellKeyOf(a, layout), a]));
  const rows = cells.map((c) => current.get(`${c.rowId}|${c.colId}`)).filter((a): a is Assignment => !!a);
  const lock = rows.some((a) => !a.locked);
  return rows.filter((a) => !!a.locked !== lock).map((a) => {
    const { locked: _drop, ...rest } = a;
    void _drop;
    return { before: a, after: lock ? { ...rest, locked: true } : rest };
  });
}

/** Apply a batch forward ('do') or backward ('undo') in one write. */
export function applyBatch(batch: Batch, dir: 'do' | 'undo') {
  if (!batch.length) return;
  const drop = new Set<string>();
  const put: Assignment[] = [];
  for (const ch of batch) {
    const from = dir === 'do' ? ch.before : ch.after;
    const to = dir === 'do' ? ch.after : ch.before;
    if (from) drop.add(from.id);
    if (to) { drop.add(to.id); put.push(to); }
  }
  db.replace('assignments', [...db.list('assignments').filter((a) => !drop.has(a.id)), ...put]);
}

/** New draft for the month and unit: empty or a copy of another version. */
export function createDraft(board: Board, month: YearMonth, actorId: string, copyFrom?: ScheduleVersion): ScheduleVersion {
  const number = nextVersionNumber(db.list('versions'), month, board.unit);
  const version: ScheduleVersion = {
    id: `ver_${board.unit}_${month}_${number}_${newId('v').slice(2, 8)}`, month, unit: board.unit, status: 'draft', number,
    createdBy: actorId, createdAt: nowIso(),
  };
  db.upsert('versions', version);
  if (copyFrom) {
    const copies = versionAssignments(copyFrom.id).map((a) => ({
      ...a, id: `as_${version.id}_${a.personId}_${a.date}${a.post ? `_${a.post}` : ''}`, versionId: version.id,
    }));
    db.replace('assignments', [...db.list('assignments'), ...copies]);
  }
  audit(actorId, 'schedule.draft_created', `${board.unit} ${month} v${number}${copyFrom ? ` (kopija v${copyFrom.number})` : ' (prazen)'}`);
  return version;
}

export function setVersionStatus(version: ScheduleVersion, status: 'draft' | 'review', actorId: string) {
  db.upsert('versions', { ...version, status });
  audit(actorId, status === 'review' ? 'schedule.sent_to_review' : 'schedule.back_to_draft', `${version.unit} ${version.month} v${version.number}`);
  if (status === 'review') {
    const at = nowIso();
    const readers = db.list('accounts').filter((a) => a.status === 'active' && a.personId !== actorId && a.roles.some((r) => r === 'superadmin' || r === 'head'));
    if (readers.length) {
      db.upsert('notifications', ...readers.map((a): AppNotification => ({
        id: newId('ntf'), personId: a.personId, kind: 'schedule.review', read: false, createdAt: at, link: 'urnik',
        text: `Urnik ${version.unit} za ${formatMonth(version.month)} (v${version.number}) čaka na pregled.`,
      })));
    }
  }
}

export function deleteDraft(version: ScheduleVersion, actorId: string) {
  if (version.status === 'published') return;
  db.replace('assignments', db.list('assignments').filter((a) => a.versionId !== version.id));
  db.remove('versions', version.id);
  audit(actorId, 'schedule.draft_deleted', `${version.unit} ${version.month} v${version.number}`);
}

/**
 * Publish: the version becomes the one employees see. Notifies every person of the unit, marks the
 * month as published and writes the audit trail (one line per changed cell when it replaces a published version).
 */
export function publishVersion(version: ScheduleVersion, board: Board, people: Person[], valueLabel: (v: string | null) => string, actorId: string): { notified: number; changes: number } {
  const versions = db.list('versions');
  const previous = latestPublished(versions, version.month, version.unit);
  const at = nowIso();
  db.upsert('versions', { ...version, status: 'published', publishedAt: at, scheduledAt: undefined });

  const label = `${board.label}, ${formatMonth(version.month)}`;
  const diff = previous ? diffAssignments(versionAssignments(previous.id), versionAssignments(version.id), board.layout) : [];
  const touched = diffPersons(diff, board.layout);
  const personName = new Map(db.list('persons').map((p) => [p.id, p.displayName]));
  const notes: AppNotification[] = people.map((p) => ({
    id: newId('ntf'), personId: p.id, kind: previous ? 'schedule.updated' : 'schedule.published', read: false, createdAt: at, link: 'moj-urnik',
    text: !previous ? `Objavljen je urnik: ${label}.`
      : touched.has(p.id) ? `Urnik ${label} je spremenjen (v${version.number}). Spremenjene so tudi tvoje izmene, preveri Moj urnik.`
        : `Urnik ${label} je posodobljen (v${version.number}). Tvoje izmene so ostale enake.`,
  }));
  if (notes.length) db.upsert('notifications', ...notes);

  const period = db.list('periods').find((p) => p.month === version.month);
  if (period) db.upsert('periods', { ...period, status: 'published' });
  else {
    const [y, m] = version.month.split('-').map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 10);
    db.upsert('periods', { id: version.month, month: version.month, wishDeadline: prev, status: 'published' });
  }

  audit(actorId, 'schedule.published', `${version.unit} ${version.month} v${version.number}${previous ? `, sprememb glede na v${previous.number}: ${diff.length}` : ''}, obveščenih ${notes.length}`);
  if (previous && diff.length) {
    db.upsert('audit', ...diff.map((d, i) => {
      const who = board.layout === 'people' ? personName.get(d.rowId) ?? d.rowId : d.colId;
      return {
        id: newId(`aud${i}`), at, actorId, action: 'schedule.change',
        detail: `${version.unit} v${version.number}: ${who}, ${formatDate(d.date)}: ${valueLabel(d.before)} → ${valueLabel(d.after)}`,
      };
    }));
  }
  return { notified: notes.length, changes: diff.length };
}

/** Plan publishing of a draft for a later time (or cancel the plan with `null`). */
export function schedulePublish(version: ScheduleVersion, at: string | null, actorId: string) {
  if (version.status === 'published') return;
  db.upsert('versions', { ...version, scheduledAt: at ?? undefined });
  audit(actorId, at ? 'schedule.publish_scheduled' : 'schedule.publish_unscheduled', `${version.unit} ${version.month} v${version.number}${at ? `, ob ${at}` : ''}`);
}

/**
 * Publish every version whose planned time has passed. Runs in an open admin session (see useScheduledPublish);
 * nothing runs on the server while no admin has the app open.
 */
export function publishDue(actorId: string, nowMs: number = Date.now()): number {
  const due = dueVersions(db.list('versions'), nowMs);
  if (!due.length) return 0;
  const persons = db.list('persons');
  const assignments = db.list('assignments');
  for (const v of due) {
    const board = BOARDS.find((b) => b.unit === v.unit);
    if (!board) continue;
    const people = boardPersons(persons, board, assignments.filter((a) => a.versionId === v.id).map((a) => a.personId));
    const names = new Map(persons.map((p) => [p.id, p.displayName]));
    publishVersion(v, board, people, (x) => (x === null ? 'prazno' : board.layout === 'posts' ? names.get(x) ?? x : x), actorId);
  }
  return due.length;
}
