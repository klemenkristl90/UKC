// Work posts of the pripravniki schedule (columns of the 'posts' layout). Default code list;
// the app reads the `posts` table, so the list is editable. Structure follows the existing sheet.
import type { WorkPost } from './types';

type Def = [id: string, label: string, start: string, end: string, code: string];
const D = (id: string, label = id): Def => [id, label, '07:30', '15:30', 'PRD'];
const P = (id: string, label = id): Def => [id, label, '15:00', '23:00', 'PRP'];

const SECTIONS: [string, Def[]][] = [
  ['UC EzB', [
    D('DOP1', 'DOP1 (INP)'), D('DOP2', 'DOP2 (INP)'), D('DOP3', 'DOP3 (INP)'), D('DOP4', 'DOP4 (INP)'), D('DOP5', 'DOP5 (INP)'), D('DOP6', 'DOP6 (INP)'),
    P('POP1', 'POP1 (INP)'), P('POP2', 'POP2 (INP)'), P('POP3', 'POP3 (INP)'), P('POP4', 'POP4 (IPP)'), P('POP5', 'POP5 (IPP)'),
    ['NOCNI', 'NOČNI INP', '23:00', '07:00', 'PRN'],
  ]],
  ['UC EzP', [
    D('A1D'), D('A2D'), P('A1P'), P('A2P'),
    ['OPAZ-D', 'Opaz. Dop', '07:00', '15:00', 'PRD'], P('OPAZ-P', 'Opaz. Pop'), D('MOP-D', 'MOP dop'), P('MOP-P', 'MOP pop'),
  ]],
  ['EHP (ZD)', [['AD1', 'AD1', '07:00', '15:00', 'PRD'], D('AD2'), P('AP1'), P('AP2')]],
  ['NRV', [['NRV-D', 'NRV dop', '07:00', '15:00', 'PRD'], P('NRV-P', 'NRV pop')]],
  ['Pediatrija', [D('PED-D', 'PD'), P('PED-P', 'PP')]],
  ['Anestezija', [D('ANEST', 'Anest.')]],
  ['Nevrologija', [D('NEVRO', 'Nevro.')]],
  ['Ginekologija', [D('GIN', 'Gineko.')]],
  ['Oftalmologija', [D('OFT', 'Oftalm.')]],
  ['ORL', [D('ORL')]],
];

export const DEFAULT_POSTS: WorkPost[] = SECTIONS.flatMap(([section, defs]) => defs.map(([id, label, start, end, code]) => ({
  id, unit: 'PRIP' as const, label, section, start, end, code, order: 0,
}))).map((p, i) => ({ ...p, order: i + 1 }));

export function sortedPosts(posts: WorkPost[], unit: string): WorkPost[] {
  return posts.filter((p) => p.unit === unit).sort((a, b) => a.order - b.order);
}
