import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void) => {
  window.addEventListener('popstate', notify);
  return () => window.removeEventListener('popstate', notify);
};
const location = () => window.location.pathname + window.location.search;

/** Internal navigation preserves the signed-in visit; normal anchors still support new tabs. */
export function navigate(destination: string, replace = false) {
  const url = new URL(destination, window.location.origin);
  if (url.origin !== window.location.origin) return;
  window.history[replace ? 'replaceState' : 'pushState']({}, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function useScreen() {
  return useSyncExternalStore(subscribe, location);
}
