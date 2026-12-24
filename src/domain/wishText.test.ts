import { describe, expect, it } from 'vitest';
import { parseWishText, planWishItems, skippedLeaveText } from './wishText';

const M = '2027-02';
const run = (t: string) => parseWishText(t, M, []);

describe('parseWishText', () => {
  it('reads leave over a range', () => {
    const r = run('Dopust od 10. do 14.');
    expect(r.items).toHaveLength(1);
    expect(r.items[0].type).toBe('LD');
    expect(r.items[0].dates).toEqual(['2027-02-10', '2027-02-11', '2027-02-12']);
  });
  it('reads "ne morem" with a list of days and a short range', () => {
    const r = run('ne morem 3., 5. in 20.-21.');
    expect(r.items[0].type).toBe('X');
    expect(r.items[0].dates).toEqual(['2027-02-03', '2027-02-05', '2027-02-20', '2027-02-21']);
  });
  it('puts the days before the keyword to it', () => {
    expect(run('5. in 6. prosto').items[0]).toMatchObject({ type: 'F', dates: ['2027-02-05', '2027-02-06'] });
  });
  it('handles two wishes in one sentence', () => {
    const r = run('dopust 1.-3. in ne morem 15.');
    expect(r.items.map((i) => i.type)).toEqual(['LD', 'X']);
    expect(r.items[1].dates).toEqual(['2027-02-15']);
  });
  it('expands weekdays and weekends over the month', () => {
    const r = run('ob sobotah ne morem');
    expect(r.items[0].dates).toHaveLength(4);
    expect(run('brez noči ob vikendih').items[0]).toMatchObject({ type: 'XN' });
    expect(run('brez noči ob vikendih').items[0].dates).toHaveLength(8);
  });
  it('works without diacritics and with month names', () => {
    expect(run('zelim nocno 12. februarja').items[0]).toMatchObject({ type: 'WN', dates: ['2027-02-12'] });
  });
  it('does not enter days of another month', () => {
    const r = run('prosto 5. 3.');
    expect(r.items).toHaveLength(0);
    expect(r.otherMonth).toHaveLength(1);
  });
  it('marks soft wishes as nice and keeps unknown text', () => {
    const r = run('po možnosti prosto 8.\nkaj pa torta');
    expect(r.items[0].priority).toBe('nice');
    expect(r.unknown).toEqual(['kaj pa torta']);
  });
  it('does not take a time for a date', () => {
    expect(run('ne morem 13.00').items).toHaveLength(0);
  });
  it('later items win on the same day', () => {
    const plan = planWishItems(run('ne morem 3.-5. in prosto 4.').items);
    expect(plan.find((i) => i.type === 'X')!.dates).toEqual(['2027-02-03', '2027-02-05']);
  });
});

describe('parseWishText: ambiguous input is never entered silently', () => {
  const dec = (t: string) => parseWishText(t, '2026-12', []);
  it('W-04 reversed range goes to unknown', () => {
    const r = dec('Dopust od 30. do 2.');
    expect(r.items).toHaveLength(0);
    expect(r.unknown.join(' ')).toMatch(/obrnjen/);
  });
  it('W-05 date period does not split the sentence', () => {
    const r = run('Ne morem 5. Prosto 6.');
    expect(r.items.map((i) => [i.type, i.dates])).toEqual([['X', ['2027-02-05']], ['F', ['2027-02-06']]]);
  });
  it('W-06 plain ranges and lists', () => {
    expect(run('dopust 10-14').items[0].dates).toHaveLength(3); // Sat and Sun are skipped
    expect(run('dopust od 10 do 14').items[0].dates).toHaveLength(3);
    expect(run('prosto 5, 6 in 7').items[0].dates).toEqual(['2027-02-05', '2027-02-06', '2027-02-07']);
    expect(run('prosto 5. 6. 7.').items[0].dates).toEqual(['2027-02-05', '2027-02-06', '2027-02-07']);
    expect(run('prosto 10. 11. 12. 13. 14.').items[0].dates).toHaveLength(5);
  });
  it('W-07 weekday that does not match the date is reported', () => {
    const r = run('Ne morem v petek 15.');
    expect(r.items).toHaveLength(0);
    expect(r.unknown.join(' ')).toMatch(/ne ujema/);
  });
  it('W-08 exceptions, ordinals and weekday ranges go to unknown', () => {
    for (const t of ['ne morem od ponedeljka do srede', 'ne morem prvi petek', 'ne morem 10. do 12. razen 11.', 'ne morem 15/1']) {
      const r = run(t);
      expect(r.items, t).toHaveLength(0);
      expect(r.unknown, t).toHaveLength(1);
    }
  });
  it('W-09 the same unknown message is reported once', () => {
    expect(run('ne morem 31.\nne morem 31.').unknown).toHaveLength(1);
  });
  it('W-10 the word "si" is not education', () => {
    expect(run('ne vem si 7.').items.every((i) => i.type !== 'SI')).toBe(true);
  });
});

describe('leave is never read onto weekends and holidays', () => {
  it('skips them and says why; an only-weekend leave gives no item', () => {
    const r = run('Dopust od 12. do 16.');
    expect(r.items[0].dates).toEqual(['2027-02-12', '2027-02-15', '2027-02-16']);
    expect(r.skipped.map((s) => [s.date, s.reason])).toEqual([['2027-02-13', 'weekend'], ['2027-02-14', 'weekend']]);
    expect(skippedLeaveText(r.skipped)).toContain('sobota ali nedelja');
    const w = run('dopust 13.');
    expect(w.items).toHaveLength(0);
    expect(w.skipped).toHaveLength(1);
    expect(run('ne morem 13.').items[0].dates).toEqual(['2027-02-13']);
  });
});

describe('parseWishText: how people really write (24. 12. 2026)', () => {
  const m = (t: string, ym = '2027-03') => parseWishText(t, ym, []);
  const flat = (r: ReturnType<typeof m>) => r.items.map((i) => `${i.type}:${i.dates.map((d) => Number(d.slice(8))).join(',')}`);
  it('a shift word after the date is a wish for that shift', () => {
    expect(flat(m('5.3. EzB nočni\n6.3. EzB dnevni'))).toEqual(['WN:5', 'WD:6']);
  });
  it('a heading gives the same meaning to the bare dates under it', () => {
    expect(flat(m('Kdaj ne morem:\n5.3.\n7.3.\n11.3.-15.3.'))).toEqual(['X:5', 'X:7', 'X:11,12,13,14,15']);
  });
  it('under "fraj" a line with only a day shift means no day shift', () => {
    expect(flat(m('Prosim za fraj:\n1. Mar. Dnevno\n2.3. Dnevno in nočno'))).toEqual(['XD:1', 'F:2']);
  });
  it('a month heading is the month of the lines below it', () => {
    expect(m('MAREC 2027:\n8. prosto\nAPRIL:\n9. prosto').items.map((i) => i.dates)).toEqual([['2027-03-08']]);
  });
  it('ranges across months, "do vključno", "dalje" and "do 12."', () => {
    expect(flat(m('12.2. - 3.3. prosto'))).toEqual(['F:1,2,3']);
    expect(flat(m('prosto od 10. do vključno 12.'))).toEqual(['F:10,11,12']);
    expect(flat(m('Od 29.3. dalje dopust'))).toEqual(['LD:29,30,31']);
    expect(flat(m('dopust do 3.'))).toEqual(['LD:1,2,3']);
  });
  it('times are not days, and the end time of work elsewhere is kept', () => {
    const r = m('13.3. EHP do 13.00');
    expect(r.items[0]).toMatchObject({ type: 'EXT', label: 'EHP', to: '13:00', dates: ['2027-03-13'] });
    expect(m('dnevna izmena 7.00-20.30: 6.3., 9.3.').items[0].dates).toEqual(['2027-03-06', '2027-03-09']);
  });
  it('"vikend 14.-16." is a label, the stated days stand; a named weekday must fit the date', () => {
    expect(flat(m('prosto vikend 12.-14.'))).toEqual(['F:12,13,14']);
    expect(m('ne morem v petek 15.').items).toHaveLength(0);
  });
  it('typos, "brez noči" and a shift refusal that comes after the days', () => {
    expect(flat(m('denvno 5.3.'))).toEqual(['WD:5']);
    expect(flat(m('25.3. ne piše nočno'))).toEqual(['XN:25']);
    expect(flat(m('Četrtki brez noči'))).toEqual(['XN:4,11,18,25']);
  });
  it('what it cannot hold is reported with a reason, not guessed', () => {
    for (const t of ['lahko 2x X: 10, 13, 14', 'ne morem 4. ali 5.', 'vsaj 16x', 'delam 12 h tedensko', '13.3. dnevno: izpit', '13.3. dopoldne FZV']) {
      const r = m(t);
      expect(r.items, t).toHaveLength(0);
      expect(r.unknown, t).toHaveLength(1);
    }
    expect(m('ne morem 4. ali 5.').unknown[0]).toMatch(/vpiši ročno/);
  });
  it('a remark in brackets does not take the days of the main sentence', () => {
    expect(flat(m('Najmanj mi ustrezajo torki. (Če bo problem za 30.3. pa sem tudi lahko)'))).toEqual(['X:2,9,16,23,30']);
    expect(flat(m('Od 31.3. dalje dopust (vsaj do 18.4.)'))).toEqual(['LD:31']);
  });
  it('days after "saj" or "ker" are the reason, not the wish', () => {
    expect(flat(m('26.3. ne morem delati nočne službe, saj v noči iz 26. na 27.3. potujem'))).toEqual(['XN:26']);
  });
  it('greetings and list introductions are not reported as not understood', () => {
    const r = m('Zdravo,\nDelam pa lahko:\n3.3. EzB dnevna\nHvala in lep pozdrav');
    expect(flat(r)).toEqual(['WD:3']);
    expect(r.unknown).toEqual([]);
  });
});
