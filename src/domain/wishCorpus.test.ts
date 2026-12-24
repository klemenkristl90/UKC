import { describe, expect, it } from 'vitest';
import { scoreCorpus } from './wishCorpusEval';

// Before the 24. 12. 2026 rework the parser read 13 of 62 wish cases completely (21 %), 51 of 229 days.
describe('free-text wishes against the corpus of real writing styles', () => {
  const s = scoreCorpus();
  it('reads (almost) every case that holds wishes, and never enters a wrong day', () => {
    expect(s.wrong, s.results.filter((r) => r.outcome === 'wrong').map((r) => r.c.id).join(',')).toBe(0);
    expect(s.dayWrong).toBe(0);
    expect(s.missedSilent, s.results.filter((r) => r.outcome === 'missed-silent').map((r) => r.c.id).join(',')).toBe(0);
    expect(s.understood / s.wishCases).toBeGreaterThanOrEqual(0.95);
    expect(s.dayHit / s.dayWant).toBeGreaterThanOrEqual(0.95);
  });
  it('says "not understood" for counts, "one of these days", hours and unknown codes', () => {
    const unsupported = s.results.filter((r) => r.c.e === null);
    expect(unsupported.length).toBeGreaterThan(10);
    expect(unsupported.every((r) => r.outcome === 'flagged')).toBe(true);
  });
});
