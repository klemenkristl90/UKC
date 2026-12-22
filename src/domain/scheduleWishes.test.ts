import { describe, expect, it } from 'vitest';
import { wishConflict, type DayWish } from './scheduleWishes';

describe('wishConflict', () => {
  const day = { kind: 'shift' as const, isNight: false, code: 'BD1' }, night = { kind: 'shift' as const, isNight: true, code: 'BN1' }, leave = { kind: 'absence' as const, isNight: false, code: 'LD' };
  const w = (type: DayWish['type'], priority: 'must' | 'nice' = 'must'): DayWish => ({ type, priority, standing: false });
  it('asks when a shift is entered on a day the person marked', () => {
    expect(wishConflict([w('X')], day, undefined)?.hard).toBe(true);
    expect(wishConflict([w('XN')], night, undefined)?.hard).toBe(true);
    expect(wishConflict([w('F', 'nice')], day, undefined)?.hard).toBe(false);
  });
  it('does not ask when the change agrees with the wish', () => {
    expect(wishConflict([w('XN')], day, undefined)).toBeNull();
    expect(wishConflict([w('WD')], day, undefined)).toBeNull();
    expect(wishConflict([w('LD')], leave as never, undefined)).toBeNull();
    expect(wishConflict([w('X')], undefined, day)).toBeNull(); // emptying a day the person cannot work
    expect(wishConflict(undefined, day, undefined)).toBeNull();
  });
  it('asks when a shift the person asked for is removed', () => {
    expect(wishConflict([w('WD')], undefined, day)?.message).toContain('odstranjena');
    expect(wishConflict([w('WN')], undefined, day)).toBeNull();
  });
});
