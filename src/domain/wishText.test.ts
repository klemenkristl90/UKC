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
