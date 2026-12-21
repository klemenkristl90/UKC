// RLS tests on PGlite (WASM Postgres): migrations + generated seed, then queries as different users.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { buildSeedSql, SEED_PATH } from '../../scripts/build-seed-sql';

const dir = path.resolve(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

// Minimal Supabase stand-ins: auth schema, auth.uid() reading the JWT claim GUC, roles.
const AUTH_STUB = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to authenticated, anon;
`;

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// person -> auth user. Accounts of these persons get linked in setup.
const U = {
  admin: { p: 'SPEC01', id: uid(1) }, a: { p: 'SPEC02', id: uid(2) }, b: { p: 'SPEC03', id: uid(3) },
  editor: { p: 'UREJ01', id: uid(4) }, head: { p: 'PRED01', id: uid(6) },
  invited: { p: 'POV01', id: uid(7) }, pending: { p: 'CAKA01', id: uid(8) },
};
type Who = keyof typeof U | null | 'nobody';

let db: PGlite;

/** Run fn inside a transaction as the given user (role authenticated, JWT sub set), always rolled back. */
async function as<T>(who: Who, fn: () => Promise<T>): Promise<T> {
  await db.exec('begin');
  try {
    await db.exec('set local role authenticated');
    const sub = who === null ? '' : who === 'nobody' ? uid(99) : U[who].id;
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    return await fn();
  } finally {
    await db.exec('rollback');
  }
}
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const count = async (sql: string, params: unknown[] = []) => Number((await q<{ n: string }>(`select count(*) n from (${sql}) x`, params))[0].n);
/** Statement that must be rejected with an error (inside a savepoint so the transaction survives). */
async function denied(sql: string, params: unknown[] = []) {
  await db.exec('savepoint s');
  try { await db.query(sql, params); } catch (e) { await db.exec('rollback to s'); return String((e as Error).message); }
  await db.exec('release s');
  return null;
}
const affected = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).affectedRows ?? 0;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  await db.exec(read('migrations/0001_schema.sql'));
  await db.exec(read('migrations/0002_rls.sql'));
  await db.exec(read('migrations/0003_sick_reports.sql'));
  await db.exec(read('migrations/0004_payslips.sql'));
  await db.exec(read('seed/seed.sql'));
  for (const u of Object.values(U)) {
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())`, [u.id, `${u.p.toLowerCase()}@demo.invalid`]);
    if (u.p !== 'POV01' && u.p !== 'CAKA01') await db.query(`update accounts set auth_user_id = $1 where person_id = $2`, [u.id, u.p]);
  }
  // Fixtures owned by A (SPEC02) and others.
  await db.exec(`
    insert into wishes (id, person_id, date, type, priority, note) values ('t_wish_a', 'SPEC02', '2027-03-05', 'X', 'must', 'private');
    insert into wishes (id, person_id, date, type, priority) values ('t_wish_bs', 'SPEC02', '2027-03-08', 'BS', 'must');
    insert into wishes (id, person_id, date, type, priority) values ('t_wish_b', 'SPEC03', '2027-03-06', 'X', 'must');
    insert into wish_submissions (id, person_id, month, status, free_text) values ('t_sub_a', 'SPEC02', '2027-03', 'draft', 'opomba A');
    insert into wish_submissions (id, person_id, month, status) values ('t_sub_b', 'SPEC03', '2027-03', 'draft');
    insert into absences (id, person_id, type, date_from, date_to, status, note) values
      ('t_abs_a', 'SPEC02', 'BS', '2027-03-01', '2027-03-03', 'approved', 'zdravstveni razlog A'),
      ('t_abs_a2', 'SPEC02', 'LD', '2027-03-10', '2027-03-11', 'requested', 'dopust A');
    insert into versions (id, month, unit, status, number, created_by) values
      ('t_ver_ezp_draft', '2027-03', 'EZP', 'draft', 1, 'SPEC01'),
      ('t_ver_ezb_draft', '2027-03', 'EZB', 'draft', 2, 'SPEC01'),
      ('t_ver_ezb_review', '2027-03', 'EZB', 'review', 3, 'SPEC01');
    insert into assignments (id, version_id, person_id, date, code, source) values
      ('t_as_ezp', 't_ver_ezp_draft', 'SPEC02', '2027-03-04', 'BD1', 'manual'),
      ('t_as_ezb', 't_ver_ezb_draft', 'SPEC02', '2027-03-04', 'BD1', 'manual'),
      ('t_as_rev', 't_ver_ezb_review', 'SPEC02', '2027-03-05', 'BD1', 'manual');
    insert into notifications (id, person_id, kind, text) values ('t_ntf_a', 'SPEC02', 'x', 'za A'), ('t_ntf_b', 'SPEC03', 'x', 'za B');
    insert into open_shifts (id, version_id, date, code, from_person_id, reason, status, offered_to)
      values ('t_os', 't_ver_ezp_draft', '2027-03-04', 'BD1', 'SPEC02', 'sick', 'open', '{SPEC03}');
  `);
}, 60_000);
afterAll(async () => { await db.close(); });

describe('setup', () => {
  it('seed.sql is up to date with buildSeed()', () => {
    expect(fs.readFileSync(SEED_PATH, 'utf8')).toBe(buildSeedSql());
  });
  it('seed contains only demo e-mail addresses', () => {
    const mails = read('seed/seed.sql').match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+/g) ?? [];
    expect(mails.length).toBeGreaterThan(0);
    expect(mails.every((m) => m.endsWith('@demo.invalid'))).toBe(true);
  });
  it('every table has RLS enabled and forced', async () => {
    const rows = await q<{ relname: string }>(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)`);
    expect(rows).toEqual([]);
  });
  it('payslips: only the owner reads them, not even the superadmin', async () => {
    await db.exec(`insert into payslips (id, person_id, month, gross, net, source) values ('t_ps_b', 'SPEC02', '2027-01', 3000, 2000, 'manual')`);
    await as('a', async () => { expect(await count(`select 1 from payslips where id = 't_ps_b'`)).toBe(1); });
    await as('b', async () => { expect(await count(`select 1 from payslips where id = 't_ps_b'`)).toBe(0); });
    await as('admin', async () => { expect(await count(`select 1 from payslips where id = 't_ps_b'`)).toBe(0); });
  });
  it('loaded all 20 tables', async () => {
    const rows = await q<{ n: string }>(`select count(*) n from pg_tables where schemaname = 'public'`);
    expect(Number(rows[0].n)).toBe(20);
    expect(await count('select 1 from assignments')).toBeGreaterThan(1000);
  });
});

describe('not signed in', () => {
  it('sees nothing (no sub)', () => as(null, async () => {
    for (const t of ['persons', 'accounts', 'wishes', 'versions', 'assignments', 'units', 'shift_types', 'swaps', 'notifications', 'audit', 'person_directory', 'absence_overview'])
      expect(await count(`select 1 from ${t}`), t).toBe(0);
  }));
  it('cannot write', () => as(null, async () => {
    expect(await denied(`insert into wishes (id, person_id, date, type, priority) values ('x', 'SPEC02', '2027-03-09', 'X', 'must')`)).not.toBeNull();
  }));
  it('an auth user without an account sees nothing either', () => as('nobody', async () => {
    expect(await count('select 1 from versions')).toBe(0);
    expect(await count('select 1 from person_directory')).toBe(0);
  }));
  it('invited or pending accounts have no privileges yet', async () => {
    await db.query(`update accounts set auth_user_id = $1 where person_id = 'CAKA01'`, [U.pending.id]);
    await as('pending', async () => { expect(await count('select 1 from versions')).toBe(0); });
    await db.query(`update accounts set auth_user_id = null where person_id = 'CAKA01'`);
  });
});

describe('wishes and submissions', () => {
  it('B cannot read A\'s wishes', () => as('b', async () => {
    expect(await count(`select 1 from wishes where person_id = 'SPEC02'`)).toBe(0);
    expect(await count(`select 1 from wishes where person_id = 'SPEC03'`)).toBeGreaterThan(0);
  }));
  it('B cannot read A\'s submission or note, neither via the views', () => as('b', async () => {
    expect(await count(`select 1 from wish_submissions where person_id = 'SPEC02'`)).toBe(0);
    expect(await count(`select 1 from submission_overview where person_id = 'SPEC02'`)).toBe(0);
    expect(await count(`select 1 from standing_wishes where person_id = 'SPEC02'`)).toBe(0);
    expect(await count(`select 1 from wish_overview where person_id = 'SPEC02'`)).toBe(0);
  }));
  it('sick leave (BS) is a valid wish type', () => as('a', async () => {
    expect(await count(`select 1 from wishes where id = 't_wish_bs' and type = 'BS'`)).toBe(1);
  }));
  it('B cannot insert or change a wish for A', () => as('b', async () => {
    expect(await denied(`insert into wishes (id, person_id, date, type, priority) values ('x', 'SPEC02', '2027-03-09', 'X', 'must')`)).not.toBeNull();
    expect(await affected(`update wishes set type = 'F' where id = 't_wish_a'`)).toBe(0);
    expect(await affected(`delete from wishes where id = 't_wish_a'`)).toBe(0);
  }));
  it('A reads and edits own wishes and the note', () => as('a', async () => {
    expect((await q<{ free_text: string }>(`select free_text from wish_submissions where id = 't_sub_a'`))[0].free_text).toBe('opomba A');
    expect(await affected(`update wishes set priority = 'nice' where id = 't_wish_a'`)).toBe(1);
    await q(`insert into wishes (id, person_id, date, type, priority) values ('t_new', 'SPEC02', '2027-03-09', 'F', 'nice')`);
  }));
  it('editor of EZP reads wishes of a person in his unit through the view, but never any note', () => as('editor', async () => {
    expect(await count(`select 1 from wishes where id = 't_wish_a'`)).toBe(0);
    const w = await q<{ note: string | null }>(`select note from wish_overview where id = 't_wish_a'`);
    expect(w).toHaveLength(1);
    expect(w[0].note).toBeNull();
    const r = await q<{ free_text: string | null }>(`select free_text from submission_overview where id = 't_sub_a'`);
    expect(r).toHaveLength(1);
    expect(r[0].free_text).toBeNull();
    expect(await count(`select 1 from wish_submissions`)).toBe(0);
  }));
  it('editor cannot edit wishes of others', () => as('editor', async () => {
    expect(await affected(`update wishes set type = 'F' where id = 't_wish_a'`)).toBe(0);
  }));
  it('admin sees all wishes and the note', () => as('admin', async () => {
    expect(await count('select 1 from wishes')).toBeGreaterThan(200);
    expect((await q<{ n: string }>(`select free_text n from wish_submissions where id = 't_sub_a'`))[0].n).toBe('opomba A');
    expect((await q<{ n: string }>(`select note n from wish_overview where id = 't_wish_a'`))[0].n).toBe('private');
  }));
  it('head does not see wishes', async () => {
    await as('head', async () => { expect(await count('select 1 from wishes')).toBe(0); });
  });
});

describe('schedule versions and assignments', () => {
  it('everyone signed in sees the published schedule', async () => {
    await as('b', async () => {
      expect(await count(`select 1 from versions where status = 'published'`)).toBe(4);
      expect(await count(`select 1 from assignments where version_id = 'ver_EZB_2027-01_1'`)).toBeGreaterThan(300);
    });
  });
  it('employee sees no draft or review versions or their assignments', () => as('b', async () => {
    expect(await count(`select 1 from versions where status <> 'published'`)).toBe(0);
    expect(await count(`select 1 from assignments where id in ('t_as_ezp', 't_as_ezb', 't_as_rev')`)).toBe(0);
  }));
  it('head sees review versions but not drafts', () => as('head', async () => {
    expect((await q<{ id: string }>(`select id from versions where status <> 'published' order by id`)).map((r) => r.id)).toEqual(['t_ver_ezb_review']);
    expect(await count(`select 1 from assignments where id = 't_as_rev'`)).toBe(1);
    expect(await count(`select 1 from assignments where id = 't_as_ezb'`)).toBe(0);
  }));
  it('admin sees everything', () => as('admin', async () => {
    expect(await count('select 1 from versions')).toBe(8);
    expect(await count(`select 1 from assignments where id like 't_as_%'`)).toBe(3);
  }));
  it('EZP editor sees and writes EZP drafts, not EZB ones', () => as('editor', async () => {
    expect(await count(`select 1 from assignments where id = 't_as_ezp'`)).toBe(1);
    expect(await count(`select 1 from assignments where id = 't_as_ezb'`)).toBe(0);
    await q(`insert into assignments (id, version_id, person_id, date, code, source) values ('t_w1', 't_ver_ezp_draft', 'SPEC03', '2027-03-07', 'BD1', 'manual')`);
    expect(await affected(`update assignments set code = 'BN1' where id = 't_as_ezp'`)).toBe(1);
    expect(await denied(`insert into assignments (id, version_id, person_id, date, code, source) values ('t_w2', 't_ver_ezb_draft', 'SPEC03', '2027-03-07', 'BD1', 'manual')`)).not.toBeNull();
    expect(await affected(`update assignments set code = 'BN1' where id = 't_as_ezb'`)).toBe(0);
    expect(await affected(`delete from assignments where version_id = 'ver_EZB_2027-01_1'`)).toBe(0);
  }));
  it('employee cannot write assignments or versions', () => as('b', async () => {
    expect(await denied(`insert into assignments (id, version_id, person_id, date, code, source) values ('t_w3', 'ver_EZB_2027-01_1', 'SPEC03', '2027-03-07', 'BD1', 'manual')`)).not.toBeNull();
    expect(await affected(`update assignments set code = 'BN1' where version_id = 'ver_EZB_2027-01_1'`)).toBe(0);
    expect(await denied(`insert into versions (id, month, unit, status, number, created_by) values ('t_v', '2027-04', 'EZB', 'draft', 1, 'SPEC03')`)).not.toBeNull();
  }));
});

describe('absences', () => {
  it('B sees neither A\'s absences nor reasons', () => as('b', async () => {
    expect(await count(`select 1 from absences where person_id = 'SPEC02'`)).toBe(0);
    expect(await count(`select 1 from absence_overview where person_id = 'SPEC02'`)).toBe(0);
  }));
  it('owner sees own absence with the reason', () => as('a', async () => {
    expect((await q<{ note: string }>(`select note from absence_overview where id = 't_abs_a'`))[0].note).toBe('zdravstveni razlog A');
  }));
  it('admin sees all reasons', () => as('admin', async () => {
    expect((await q<{ note: string }>(`select note from absences where id = 't_abs_a'`))[0].note).toBe('zdravstveni razlog A');
  }));
  it('a plain employee cannot enter sick leave for someone else', () => as('b', async () => {
    expect(await denied(`insert into absences (id, person_id, type, date_from, date_to, status, entered_by) values ('t_bs', 'SPEC02', 'BS', '2027-03-01', '2027-03-02', 'approved', 'SPEC03')`)).not.toBeNull();
  }));
  it('admin enters sick leave for someone', () => as('admin', async () => {
    await q(`insert into absences (id, person_id, type, date_from, date_to, status, entered_by) values ('t_bs_adm', 'SPEC03', 'BS', '2027-03-01', '2027-03-02', 'approved', 'SPEC01')`);
    await q(`delete from absences where id = 't_bs_adm'`);
  }));
  it('EZP editor sees approved absences of his unit without the reason', () => as('editor', async () => {
    const r = await q<{ id: string; note: string | null }>(`select id, note from absence_overview where person_id = 'SPEC02'`);
    expect(r.map((x) => x.id)).toEqual(['t_abs_a']);
    expect(r[0].note).toBeNull();
  }));
  it('employee requests own absence but cannot approve it', () => as('a', async () => {
    await q(`insert into absences (id, person_id, type, date_from, date_to, status) values ('t_new', 'SPEC02', 'LD', '2027-04-01', '2027-04-02', 'requested')`);
    expect(await denied(`insert into absences (id, person_id, type, date_from, date_to, status) values ('t_new2', 'SPEC02', 'LD', '2027-04-01', '2027-04-02', 'approved')`)).not.toBeNull();
    expect(await denied(`update absences set status = 'approved' where id = 't_abs_a2'`)).not.toBeNull();
    expect(await affected(`update absences set note = 'popravek' where id = 't_abs_a2'`)).toBe(1);
  }));
});

describe('swaps', () => {
  const ins = (requester: string, id = 't_sw') => `insert into swaps (id, type, requester_id, from_date, from_code, counterpart_id, to_date, to_code, status)
    values ('${id}', 'swap', '${requester}', '2027-03-05', 'BD1', 'SPEC03', '2027-03-06', 'BD1', 'waiting_counterpart')`;
  it('only the initiator creates a swap', async () => {
    await as('a', async () => { await q(ins('SPEC02')); });
    await as('a', async () => { expect(await denied(ins('SPEC04'))).not.toBeNull(); });
  });
  it('only the counterpart confirms; a third party and the initiator cannot', async () => {
    await db.exec(ins('SPEC02', 't_sw_x'));   // fixture as superuser
    await as('b', async () => {
      expect(await affected(`update swaps set status = 'waiting_admin' where id = 't_sw_x'`)).toBe(1);
    });
    await as('editor', async () => {
      expect(await count(`select 1 from swaps where id = 't_sw_x'`)).toBe(0);
      expect(await affected(`update swaps set status = 'waiting_admin' where id = 't_sw_x'`)).toBe(0);
    });
    await as('a', async () => {
      expect(await denied(`update swaps set status = 'waiting_admin' where id = 't_sw_x'`)).not.toBeNull();
    });
    await db.exec(`delete from swaps where id = 't_sw_x'`);
  });
  it('the counterpart cannot approve or edit the content', async () => {
    await db.exec(ins('SPEC02', 't_sw_y'));
    await as('b', async () => {
      expect(await denied(`update swaps set status = 'approved' where id = 't_sw_y'`)).not.toBeNull();
      expect(await denied(`update swaps set from_code = 'BN1' where id = 't_sw_y'`)).not.toBeNull();
    });
    await db.exec(`delete from swaps where id = 't_sw_y'`);
  });
  it('admin approves and reads the log, outsiders see only the market', async () => {
    await as('admin', async () => { expect(await count('select 1 from swaps')).toBe(6); });
    await as('editor', async () => {
      expect((await q<{ type: string }>(`select distinct type from swaps`)).map((r) => r.type)).toEqual(['market']);
    });
  });
  it('anyone can take an open market offer, but not their own', async () => {
    await as('a', async () => {
      expect(await affected(`update swaps set counterpart_id = 'SPEC02' where id = 'swp_demo_4'`)).toBe(1);
      expect(await denied(`update swaps set counterpart_id = 'SPEC05' where id = 'swp_demo_4'`)).not.toBeNull();
    });
    await as('editor', async () => {
      expect(await denied(`update swaps set counterpart_id = 'SPEC05' where id = 'swp_demo_5'`)).not.toBeNull();
    });
  });
});

describe('notifications and audit', () => {
  it('only the recipient reads notifications (not even admin)', async () => {
    await as('a', async () => { expect(await count('select 1 from notifications')).toBeGreaterThan(0); expect(await count(`select 1 from notifications where person_id <> 'SPEC02'`)).toBe(0); });
    await as('b', async () => { expect(await count(`select 1 from notifications where person_id = 'SPEC02'`)).toBe(0); });
    await as('admin', async () => { expect(await count(`select 1 from notifications where id = 't_ntf_a'`)).toBe(0); });
  });
  it('recipient can mark read, others cannot', async () => {
    await as('a', async () => { expect(await affected(`update notifications set read = true where id = 't_ntf_a'`)).toBe(1); });
    await as('b', async () => { expect(await affected(`update notifications set read = true where id = 't_ntf_a'`)).toBe(0); });
  });
  it('audit: admin reads, employee does not', async () => {
    await as('admin', async () => { expect(await count('select 1 from audit')).toBeGreaterThan(0); });
    await as('b', async () => { expect(await count('select 1 from audit')).toBe(0); });
  });
  it('everyone writes audit through the function only, with own actor', () => as('b', async () => {
    const id = (await q<{ audit_log: string }>(`select public.audit_log('test.action', 'podrobnost')`))[0].audit_log;
    expect(id).toMatch(/^aud_/);
    expect(await denied(`insert into audit (id, actor_id, action, detail) values ('t_a', 'SPEC02', 'fake', 'x')`)).not.toBeNull();
  }));
  it('audit_log records the caller as actor', async () => {
    await db.exec('begin');
    await db.exec(`set local role authenticated`);
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [U.b.id]);
    await db.query(`select public.audit_log('t.action', 'x')`);
    await db.exec(`reset role`);
    expect((await q<{ actor_id: string }>(`select actor_id from audit where action = 't.action'`))[0].actor_id).toBe('SPEC03');
    await db.exec('rollback');
  });
});

describe('persons and accounts', () => {
  it('everyone sees the basic data of all persons in the directory', () => as('b', async () => {
    expect(await count('select 1 from person_directory')).toBeGreaterThan(90);
    const r = (await q<Record<string, unknown>>(`select * from person_directory where id = 'SPEC02'`))[0];
    expect(r.display_name).toBe('Specialist 02');
    expect(r.employment_pct).toBeNull();
    expect(r).not.toHaveProperty('notification_prefs');
    // Avatar and job title are public profile data.
    expect(r.avatar).toEqual({ kind: 'preset', id: 'kri' });
  }));
  it('directory: phone and e-mail are visible when the person shares them (default)', () => as('b', async () => {
    const r = (await q<Record<string, unknown>>(`select email, phone, share_contact from person_directory where id = 'SPEC02'`))[0];
    expect(r.share_contact).toBe(true);
    expect(r.email).toBe('spec02@demo.invalid');
    expect(r.phone).toBe('+386 40 000 002');
  }));
  it('directory: with share_contact off, others see neither phone nor e-mail; owner, admin and editor-of-unit rules', async () => {
    await db.exec(`update persons set share_contact = false where id = 'SPEC02'`);
    await as('b', async () => {
      const r = (await q<Record<string, unknown>>(`select email, phone, share_contact from person_directory where id = 'SPEC02'`))[0];
      expect(r.share_contact).toBe(false);
      expect(r.email).toBeNull();
      expect(r.phone).toBeNull();
    });
    await as('editor', async () => {
      const r = (await q<Record<string, unknown>>(`select email, phone from person_directory where id = 'SPEC02'`))[0];
      expect(r.email).toBeNull();
      expect(r.phone).toBeNull();
    });
    await as('a', async () => {
      const r = (await q<Record<string, unknown>>(`select email, phone from person_directory where id = 'SPEC02'`))[0];
      expect(r.email).toBe('spec02@demo.invalid');
      expect(r.phone).toBe('+386 40 000 002');
    });
    await as('admin', async () => {
      const r = (await q<Record<string, unknown>>(`select email, phone from person_directory where id = 'SPEC02'`))[0];
      expect(r.email).toBe('spec02@demo.invalid');
      expect(r.phone).toBe('+386 40 000 002');
    });
    await db.exec(`update persons set share_contact = true where id = 'SPEC02'`);
  });
  it('owner edits avatar, title, preferred contact and sharing; not other people', () => as('a', async () => {
    expect(await affected(`update persons set avatar = '{"kind":"preset","id":"luna"}', title = 'specialist', preferred_contact = 'both', share_contact = false where id = 'SPEC02'`)).toBe(1);
    expect(await affected(`update persons set share_contact = false where id = 'SPEC03'`)).toBe(0);
  }));
  it('avatar must be a preset or a size-limited upload; preferred contact is a known value', () => as('a', async () => {
    expect(await denied(`update persons set avatar = '{"kind":"url","id":"x"}' where id = 'SPEC02'`)).not.toBeNull();
    expect(await denied(`update persons set preferred_contact = 'sms' where id = 'SPEC02'`)).not.toBeNull();
    expect(await denied(`update persons set avatar = jsonb_build_object('kind','upload','dataUrl', repeat('a', 200001)) where id = 'SPEC02'`)).not.toBeNull();
  }));
  it('seed: share_contact defaults to true and some demo people hide their contact', async () => {
    expect(await count(`select 1 from persons where share_contact = false`)).toBeGreaterThan(0);
    expect(await count(`select 1 from persons where share_contact`)).toBeGreaterThan(50);
  });
  it('base persons table: employee reads only own row (phone, prefs)', () => as('b', async () => {
    expect(await count('select 1 from persons')).toBe(1);
  }));
  it('owner and admin see email, share and annual leave; editor sees share but not leave', async () => {
    await as('a', async () => {
      const r = (await q<Record<string, unknown>>(`select email, employment_pct, annual_leave_days from person_directory where id = 'SPEC02'`))[0];
      expect(r.email).toBe('spec02@demo.invalid');
      expect(Number(r.employment_pct)).toBeGreaterThan(0);
    });
    await db.exec(`update persons set annual_leave_days = 25, schedule_note = 'opomba' where id = 'SPEC02'`);
    await as('editor', async () => {
      const r = (await q<Record<string, unknown>>(`select employment_pct, annual_leave_days, schedule_note from person_directory where id = 'SPEC02'`))[0];
      expect(Number(r.employment_pct)).toBeGreaterThan(0);
      expect(r.annual_leave_days).toBeNull();
      expect(r.schedule_note).toBe('opomba');
    });
    await as('b', async () => {
      expect((await q<Record<string, unknown>>(`select schedule_note from person_directory where id = 'SPEC02'`))[0].schedule_note).toBeNull();
    });
  });
  it('owner edits own contact data and notification settings', () => as('a', async () => {
    expect(await affected(`update persons set phone = '000 000', notification_prefs = '{"smsUrgent": true}' where id = 'SPEC02'`)).toBe(1);
    expect(await affected(`update persons set phone = 'x' where id = 'SPEC03'`)).toBe(0);
  }));
  it('employee cannot change own share, units or category', () => as('a', async () => {
    expect(await denied(`update persons set employment_pct = 50 where id = 'SPEC02'`)).not.toBeNull();
    expect(await denied(`update persons set units = '{EZB}' where id = 'SPEC02'`)).not.toBeNull();
    expect(await denied(`update persons set category = 'sekundarij' where id = 'SPEC02'`)).not.toBeNull();
  }));
  it('employee cannot give themselves roles or create accounts', () => as('a', async () => {
    expect(await affected(`update accounts set roles = '{superadmin,employee}' where person_id = 'SPEC02'`)).toBe(0);
    expect(await affected(`update accounts set editor_of = '{EZB}' where person_id = 'SPEC02'`)).toBe(0);
    expect(await denied(`insert into accounts (id, person_id, email, status, roles) values ('acc_x', 'SPEC03', 'x@demo.invalid', 'active', '{superadmin}')`)).not.toBeNull();
    expect(await count('select 1 from accounts')).toBe(1);
  }));
  it('admin sees all accounts and changes shares and roles', () => as('admin', async () => {
    expect(await count('select 1 from accounts')).toBeGreaterThan(90);
    expect(await affected(`update persons set employment_pct = 60 where id = 'SPEC02'`)).toBe(1);
    expect(await affected(`update accounts set roles = '{employee,head}' where person_id = 'SPEC02'`)).toBe(1);
  }));
  it('reference tables: everyone reads, only admin writes', async () => {
    await as('b', async () => {
      expect(await count('select 1 from shift_types')).toBeGreaterThan(30);
      expect(await denied(`insert into holidays (id, date, name) values ('x', '2031-01-01', 'x')`)).not.toBeNull();
      expect(await affected(`update shift_types set color = '#000000' where code = 'BD1'`)).toBe(0);
    });
    await as('admin', async () => { expect(await affected(`update shift_types set color = '#000000' where code = 'BD1'`)).toBe(1); });
  });
});

describe('sick reports', () => {
  it('only the person and the superadmin read a report', async () => {
    await db.exec(`insert into sick_reports (id, person_id, reported_by, date_from, date_to, status) values ('t_sick_a', 'SPEC02', 'SPEC02', '2027-03-04', '2027-03-04', 'reported')`);
    await as('a', async () => { expect(await count(`select 1 from sick_reports where id = 't_sick_a'`)).toBe(1); });
    await as('b', async () => { expect(await count(`select 1 from sick_reports where person_id = 'SPEC02'`)).toBe(0); });
    await as('editor', async () => { expect(await count(`select 1 from sick_reports`)).toBe(0); });
    await as('admin', async () => { expect(await count(`select 1 from sick_reports where id = 't_sick_a'`)).toBe(1); });
  });
  it('a person reports for himself only, cannot decide, but may withdraw an open report', () => as('a', async () => {
    await q(`insert into sick_reports (id, person_id, reported_by, date_from, date_to, status) values ('t_sick_a2', 'SPEC02', 'SPEC02', '2027-03-09', '2027-03-09', 'reported')`);
    expect(await denied(`insert into sick_reports (id, person_id, reported_by, date_from, date_to, status) values ('t_sick_x', 'SPEC03', 'SPEC02', '2027-03-09', '2027-03-09', 'reported')`)).not.toBeNull();
    expect(await denied(`insert into sick_reports (id, person_id, reported_by, date_from, date_to, status) values ('t_sick_y', 'SPEC02', 'SPEC02', '2027-03-10', '2027-03-10', 'confirmed')`)).not.toBeNull();
    expect(await affected(`update sick_reports set status = 'confirmed' where id = 't_sick_a2'`)).toBe(0);
    expect(await affected(`delete from sick_reports where id = 't_sick_a2'`)).toBe(1);
  }));
  it('the superadmin confirms', () => as('admin', async () => {
    expect(await affected(`update sick_reports set status = 'confirmed', decided_by = 'SPEC01' where id = 't_sick_a'`)).toBe(1);
  }));
});

describe('open shifts and account linking', () => {
  it('an offered person sees the shift without the reason or the person who dropped out', () => as('b', async () => {
    const r = await q<Record<string, unknown>>(`select * from open_shift_offers where id = 't_os'`);
    expect(r).toHaveLength(1);
    expect(r[0].reason).toBeNull();
    expect(r[0].from_person_id).toBeNull();
    expect(await count('select 1 from open_shifts')).toBe(0);
  }));
  it('others do not see the offer; editor of the unit sees the reason', async () => {
    await as('a', async () => { expect(await count(`select 1 from open_shift_offers`)).toBe(0); });
    await as('editor', async () => { expect((await q<{ reason: string }>(`select reason from open_shift_offers`))[0].reason).toBe('sick'); });
  });
  it('claim_account links an invited account by confirmed e-mail', async () => {
    await as('invited', async () => {
      expect((await q<{ claim_account: string }>(`select public.claim_account()`))[0].claim_account).toBe('POV01');
      expect((await q<{ status: string }>(`select status from accounts`))[0].status).toBe('active');
    });
  });
  it('claim_account refuses a user without a matching account', () => as('nobody', async () => {
    await db.exec(`reset role`);
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'niko@demo.invalid', now())`, [uid(99)]);
    await db.exec(`set local role authenticated`);
    expect(await denied(`select public.claim_account()`)).toMatch(/povabila/);
  }));
  it('register_self creates a pending, non-rostered account', () => as('nobody', async () => {
    await db.exec(`reset role`);
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'novi@demo.invalid', now())`, [uid(99)]);
    await db.exec(`set local role authenticated`);
    const pid = (await q<{ register_self: string }>(`select public.register_self('Novi', 'Uporabnik')`))[0].register_self;
    expect(pid).toMatch(/^self_/);
    expect((await q<{ status: string }>(`select status from accounts`))[0].status).toBe('pending_approval');
    expect(await count('select 1 from versions')).toBe(0); // still no privileges
  }));
});
