import '../src/data/db';
import { buildDemoSeed } from '../src/data/seed';
import { publishedAssignments } from '../src/modules/other/published';
const s = buildDemoSeed();
const pub = publishedAssignments(s.versions, s.assignments);
const m = new Map<string, string[]>();
for (const a of pub) { const k = `${a.personId}|${a.date}`; m.set(k, [...(m.get(k) ?? []), a.code]); }
const d = [...m.entries()].filter(([, v]) => v.length > 1);
console.log('pristine demo double bookings:', d.length, d.slice(0, 6).map(([k, v]) => `${k}:${v}`).join('; '));
