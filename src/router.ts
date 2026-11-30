import { useSyncExternalStore } from 'react';

const read = () => window.location.hash.replace(/^#/, '') || '/';

export function useRoute(): string {
  return useSyncExternalStore(
    (l) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); },
    read,
  );
}

export function go(path: string) {
  window.location.hash = path;
  window.scrollTo(0, 0);
}
