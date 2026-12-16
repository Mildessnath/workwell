import { useSyncExternalStore } from 'react';

/** Same API as createPersistedStore, but state lives in memory only and resets on page refresh. */
export function createMemoryStore(defaults) {
  let state = defaults;
  const listeners = new Set();
  const get = () => state;
  const set = (patch) => {
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
    listeners.forEach((l) => l());
  };
  const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
  const useStore = () => useSyncExternalStore(subscribe, get, get);
  return { get, set, subscribe, useStore };
}
