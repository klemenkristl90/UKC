import { describe, expect, it } from 'vitest';
import { parseWishText, planWishItems } from './wishText';

const M = '2027-02';
const run = (t: string) => parseWishText(t, M, []);

describe('parseWishText', () => {
  it('reads leave over a range', () => {
    const r = run('Dopust od 10. do 14.');
    expect(r.items).toHaveLength(1);
    expect(r.items[0].type).toBe('LD');
    expect(r.items[0].dates).toEqual(['2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13', '2027-02-14']);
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
