import { describe, expect, it } from 'vitest';
import { dueVersions, parsePlannedTime, shareLinks, shareMessage } from './publishShare';
import type { ScheduleVersion } from './types';

const v = (id: string, status: ScheduleVersion['status'], scheduledAt?: string): ScheduleVersion =>
  ({ id, month: '2027-02', unit: 'EZB', status, number: 1, createdBy: 'x', createdAt: '2027-01-01T00:00:00Z', scheduledAt });

describe('publish helpers', () => {
  it('finds only unpublished versions whose time has come', () => {
    const now = Date.parse('2027-01-10T10:00:00Z');
    const out = dueVersions([v('a', 'draft', '2027-01-10T09:00:00Z'), v('b', 'draft', '2027-01-10T11:00:00Z'), v('c', 'published', '2027-01-01T00:00:00Z'), v('d', 'review', '2027-01-09T00:00:00Z'), v('e', 'draft')], now);
    expect(out.map((x) => x.id)).toEqual(['d', 'a']);
  });
  it('accepts only future times', () => {
    const now = Date.parse('2027-01-10T10:00:00Z');
    expect(parsePlannedTime('', now)).toBeNull();
    expect(parsePlannedTime('nonsense', now)).toBeNull();
    expect(parsePlannedTime('2020-01-01T08:00', now)).toBeNull();
    expect(parsePlannedTime('2030-01-01T08:00', now)).toMatch(/^2030-01-01T/);
  });
  it('builds the message and links', () => {
    const m = shareMessage({ boardLabel: 'EzB in POD (urnik UC)', month: '2027-02', number: 2, updated: true, link: 'https://x.si/#moj-urnik' });
    expect(m).toContain('posodobljen (v2)');
    expect(m).toContain('https://x.si/#moj-urnik');
    expect(shareLinks('a b').viber).toBe('viber://forward?text=a%20b');
  });
});
