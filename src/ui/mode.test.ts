import { describe, expect, it } from 'vitest';
import { appMode } from './mode';

describe('appMode', () => {
  it('maps the vite mode to the app mode', () => {
    expect(appMode('admin')).toBe('admin');
    expect(appMode('employee')).toBe('employee');
  });
  it('falls back to the full shell for everything else', () => {
    for (const m of ['single', 'development', 'production', 'test', '', 'Admin']) expect(appMode(m)).toBe('full');
  });
  it('reads import.meta.env.MODE by default', () => {
    expect(appMode()).toBe('full'); // vitest runs in mode "test"
  });
});
