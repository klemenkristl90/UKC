import '../src/data/db';
import { buildDemoSeed } from '../src/data/seed';
import { parseAdminText } from '../src/domain/adminText';
const s = buildDemoSeed();
const mk = (id: string, first: string, last: string) => ({ ...s.persons[0], id, firstName: first, lastName: last, displayName: `${first} ${last}`, active: true });
const persons = [mk('P1', 'Maja', 'Horvat'), mk('P2', 'Maja', 'Kovač'), mk('P3', 'Tomaž', 'Zupan'), mk('P4', 'Nika', 'Zupan')];
for (const t of process.argv.slice(2)) {
  const r = parseAdminText(t, '2027-02', persons, s.holidays, s.shiftTypes);
  console.log(JSON.stringify(t), '=>', r.entries.map((e: any) => `${e.personId ?? '?'}${e.candidates?.length ? '[' + e.candidates.map((c: any) => c.name).join('/') + ']' : ''} ${e.kind ?? ''}:${e.code ?? e.type ?? ''} ${(e.dates ?? []).map((d: string) => +d.slice(8)).join(',')}`).join(' ; ') || '—', r.unknown.length ? `[?${r.unknown.length}]` : '', r.skipped.length ? `[preskočeno ${r.skipped.length}]` : '', r.otherMonth.length ? `[drug mesec ${r.otherMonth.length}]` : '');
}
