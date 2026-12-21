// Minimal router on plain hash names (#urnik, #moj-mesec). No slashes or query strings in the hash:
// the preview host only passes plain names. Keep other view state in React state.
import { useSyncExternalStore } from 'react';

const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l);
  return () => window.removeEventListener('hashchange', l);
};
export function useRoute(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash.replace(/^#/, ''));
}
export function navigate(name: string) {
  window.location.hash = name;
}
