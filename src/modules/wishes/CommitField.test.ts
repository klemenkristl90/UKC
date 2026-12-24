import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCommitter } from './CommitField';

describe('createCommitter (W-01)', () => {
  afterEach(() => vi.useRealTimers());
  it('writes once for a burst of keystrokes', () => {
    vi.useFakeTimers();
    const write = vi.fn();
    const c = createCommitter(write, 800);
    for (const v of ['a', 'ab', 'abc']) { c.push(v); vi.advanceTimersByTime(60); }
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(800);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('abc');
  });
  it('flush on blur writes immediately and only once', () => {
    vi.useFakeTimers();
    const write = vi.fn();
    const c = createCommitter(write, 800);
    c.push('x');
    c.flush(); c.flush();
    vi.advanceTimersByTime(2000);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
