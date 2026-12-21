// Display preferences of this device: theme (auto / light / dark) and language (sl / en). Kept in localStorage.
import { useSyncExternalStore } from 'react';

export type Theme = 'auto' | 'light' | 'dark';
export type Lang = 'sl' | 'en';
export interface Prefs { theme: Theme; lang: Lang }

const KEY = 'ukc-prefs-v1';
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return { theme: o.theme === 'light' || o.theme === 'dark' ? o.theme : 'auto', lang: o.lang === 'en' ? 'en' : 'sl' };
  } catch { return { theme: 'auto', lang: 'sl' }; }
}
let current: Prefs = load();

export function applyPrefs(p: Prefs = current) {
  const root = document.documentElement;
  if (p.theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', p.theme);
  root.lang = p.lang;
}
export function setPrefs(patch: Partial<Prefs>) {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* memory only */ }
  applyPrefs();
  listeners.forEach((l) => l());
}
export const getPrefs = () => current;
export function usePrefs(): Prefs {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getPrefs, getPrefs);
}
export function subscribePrefs(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
