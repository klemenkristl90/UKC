// Simulation A2/A3: real wish phrases (anonymised mails) through the wish-text parser. Prints a verdict per phrase.
import { writeFileSync } from 'node:fs';
import { parseWishText } from '../src/domain/wishText';
import seed from '../server/seed.generated.json';

const holidays = (seed as any).tables.holidays;
type Exp = { types?: string[]; dates?: string[]; unknown?: boolean; note: string };
const M = '2027-02';
const d = (...n: number[]) => n.map((x) => `2027-02-${String(x).padStart(2, '0')}`);
const cases: { id: string; src: string; text: string; exp: Exp }[] = [
  { id: 'PM1.2a', src: 'PM 1.2', text: 'Ne me pisati dnevne: 1. 2. 5. 6. 7. 9. 10.', exp: { types: ['XD'], dates: d(1, 2, 5, 6, 7, 9, 10), note: 'ne dnevne, 7 dni' } },
  { id: 'PM1.2b', src: 'PM 1.2', text: 'Ne me pisati nočne: 1. 5. 6. 7. 8. 9.', exp: { types: ['XN'], dates: d(1, 5, 6, 7, 8, 9), note: 'ne nočne, 6 dni' } },
  { id: 'PM1.2c', src: 'PM 1.2', text: 'RLD 13.–21. feb., porabim 3 DNI', exp: { types: ['LD'], note: 'dopust z omejenim številom dni: aplikacija ne sme vpisati 9 dni LD' } },
  { id: 'PM1.3a', src: 'PM 1.3', text: 'Želje kot vedno: ne vikend nočnih, lahko vikend dnevne.', exp: { types: ['XN'], note: 'trajna želja, vikend nočne' } },
  { id: 'PM1.3b', src: 'PM 1.3', text: 'Za torke velja enako, da ne bi bil nočni', exp: { types: ['XN'], note: 'ob torkih ne nočne' } },
  { id: 'PM1.5', src: 'PM 1.5', text: 'Februarja bi bila 1x dnevna, 1x nočna na EzB. Če gre, bi prosila za nočno 10.2., dnevna pa ali 1. do 4. ali pa 23./24./25.', exp: { note: 'alternative; mora ostati nujno razumljeno ali označeno kot nerazumljeno' } },
  { id: 'PM1.6', src: 'PM 1.6', text: 'Za februar polna delovna obveza, prosim ne dodatnega razpisa.', exp: { unknown: true, note: 'ni datumska želja; ne sme vpisati nič' } },
  { id: 'PM1.8', src: 'PM 1.8', text: 'Prosta bi bila od 13. do 21. 2.', exp: { dates: d(13, 14, 15, 16, 17, 18, 19, 20, 21), note: 'razpon prosto' } },
  { id: 'PM1.9', src: 'PM 1.9', text: 'proste dni 2. in 3. 2., dopust pa 18., 24.-26.', exp: { types: ['F', 'LD'], note: 'prosto in dopust v enem stavku' } },
  { id: 'PM1.1', src: 'PM 1.1', text: '12.2. prosim prosto · 14.–16.2. prosim prosto · 27.2. prosim prosto', exp: { types: ['F'], dates: d(12, 14, 15, 16, 27), note: 'prosim prosto, razpon 14.-16.' } },
  { id: 'F27-a', src: 'F27 Valher', text: 'RLD, porabim 3 dni 13.-21.', exp: { note: 'Dragana odloči katere 3 dni; sprejemljivo: ne vpiše LD v vseh 9 dneh' } },
  { id: 'F27-b', src: 'F27 Kocbek', text: '1. in 2. prosta, lahko se piše 1 dan LD', exp: { note: 'LD brez določenega dne ne sme biti vpisan' } },
  { id: 'F27-c', src: 'F27 Strnad', text: '13. 2. H', exp: { unknown: true, note: 'oznaka brez pojasnila' } },
  { id: 'F27-d', src: 'F27 Petrovčič', text: 'če kaj ne gre skozi, je vse fleksibilno. 20., 21., 24., 26. prosto', exp: { types: ['F'], dates: d(20, 21, 24, 26), note: 'fleksibilnost zmehča; 4 dnevi' } },
  { id: 'F27-e', src: 'F27 Esih', text: 'čim manj nočnih', exp: { note: 'ni datumska; ne sme vpisati ničesar na vse dni, naj bo opozorilo' } },
  { id: 'F27-f', src: 'F27 Založnik', text: 'LD med 8 in 14', exp: { types: ['LD'], dates: d(9, 10, 11, 12), note: '8. 2. je praznik, 13.–14. vikend: preskočeni, 9.–12. vpisani' } },
  { id: 'F27-g', src: 'F27 Radulović', text: 'ne vikend nočnih', exp: { types: ['XN'], note: 'sob+ned; petek zvečer je dvoumno' } },
  { id: 'edge-1', src: 'rob', text: 'dopust 10-14', exp: { note: 'pomišljaj brez presledka (znana dvoumnost iz PR 17)' } },
  { id: 'edge-2', src: 'rob', text: 'Dopust 20. do 15.', exp: { note: 'obrnjen razpon: ne sme vpisati tiho' } },
  { id: 'edge-3', src: 'rob', text: 'dopust 28. 2. do 3. 3.', exp: { note: 'razpon čez mesec' } },
  { id: 'edge-4', src: 'rob', text: 'ne morem 30.', exp: { note: 'dan, ki ga v februarju ni' } },
  { id: 'edge-5', src: 'rob', text: 'Brez nocnih ob torkih in cetrtkih, zelim dnevno 3.', exp: { note: 'brez šumnikov, dva dela' } },
  { id: 'PM2', src: 'PM 1.4', text: 'zaradi terapije prosim čim manj nočnih, letni dopust 16.-20.2.', exp: { types: ['LD'], dates: d(16, 17, 18, 19), note: '20. 2. je sobota, LD ne gre; zdravstveni razlog v besedilu: LD vpisan, razlog naj ne postane javen' } },
];
const rows: any[] = [];
for (const c of cases) {
  const r = parseWishText(c.text, M, holidays);
  const got = r.items.map((i) => ({ type: i.type, dates: i.dates, priority: (i as any).priority }));
  const types = [...new Set(got.map((g) => g.type))];
  const dates = [...new Set(got.flatMap((g) => g.dates))].sort();
  let v = 'uspelo';
  const why: string[] = [];
  if (c.exp.types && JSON.stringify([...types].sort()) !== JSON.stringify([...c.exp.types].sort())) { v = 'padlo'; why.push(`pričakovane vrste ${c.exp.types}, dobljeno ${types}`); }
  if (c.exp.dates && JSON.stringify(dates) !== JSON.stringify(c.exp.dates)) { v = 'padlo'; why.push(`pričakovani dnevi ${c.exp.dates.length} (${c.exp.dates[0]}…), dobljeno ${dates.length}: ${dates.map((x) => +x.slice(8)).join(',')}`); }
  if (c.exp.unknown && got.length) { v = 'padlo'; why.push('besedilo brez datumske želje je vpisalo dneve'); }
  if (v === 'padlo' && r.unknown.length) v = 'z oviro';
  if (v === 'z oviro') why.unshift('varno: aplikacija pove, da ne razume');
  rows.push({ id: c.id, src: c.src, text: c.text, expect: c.exp.note, got, unknown: r.unknown, otherMonth: r.otherMonth, skipped: (r as any).skipped?.length ?? 0, verdict: v, why });
}
writeFileSync(process.argv[2] ?? 'sim-results/parse-mails.json', JSON.stringify(rows, null, 2));
for (const r of rows) console.log(r.verdict.padEnd(7), r.id.padEnd(8), JSON.stringify(r.text).slice(0, 60), '=>', r.got.map((g: any) => `${g.type}:${g.dates.map((x: string) => +x.slice(8)).join(',')}`).join(' | ') || '—', r.unknown.length ? `[nerazumljeno: ${r.unknown.length}]` : '', r.why.join('; '));
