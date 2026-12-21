import { describe, expect, it, vi } from 'vitest';

describe('saveFile with the host save API', () => {
  it('saves through claude.use("downloads") and reports a declined save without falling back', async () => {
    const save = vi.fn().mockResolvedValueOnce({ status: 'saved' }).mockRejectedValueOnce({ code: 'declined', message: 'no' });
    (globalThis as { claude?: unknown }).claude = { use: vi.fn(async (name: string) => (name === 'downloads' ? { save } : null)) };
    const { prepareHostDownloads, saveFile } = await import('./download');
    prepareHostDownloads();
    await new Promise((r) => setTimeout(r, 0));
    expect(await saveFile('BEGIN:VCALENDAR', 'a.ics', 'text/calendar')).toEqual({ ok: true, message: 'Shranjeno: »a.ics«.' });
    expect(save).toHaveBeenCalledWith({ filename: 'a.ics', data: 'BEGIN:VCALENDAR' });
    expect((await saveFile('x', 'b.ics', 'text/calendar')).message).toBe('Shranjevanje je preklicano.');
    delete (globalThis as { claude?: unknown }).claude;
  });
});
