import { describe, expect, it } from 'vitest';
import { validateRequest } from './requests';

describe('leave request over weekends and holidays', () => {
  const base = { type: 'leave' as const, description: '' };
  it('refuses a request with no working day, accepts a range with working days inside', () => {
    expect(validateRequest({ ...base, from: '2027-02-13', to: '2027-02-14' }).from).toContain('Dopusta ni mogoče');
    expect(validateRequest({ ...base, from: '2027-05-01', to: '2027-05-02' }).from).toBeDefined(); // Saturday + May Day
    expect(validateRequest({ ...base, from: '2027-02-12', to: '2027-02-15' }).from).toBeUndefined();
    expect(validateRequest({ type: 'sick', description: '', from: '2027-02-13', to: '2027-02-14' }).from).toBeUndefined();
  });
});
