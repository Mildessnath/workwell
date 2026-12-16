import { createMemoryStore } from './memoryStore.js';

// Memory-only: always starts in DEMO after a page refresh (REAL needs a fresh runtime connection anyway).
export const dataModeStore = createMemoryStore({ mode: 'demo' });

/** REAL is always selectable; whether it has data depends on the runtime MQTT connection. */
export function useDataMode() {
  const { mode } = dataModeStore.useStore();
  return {
    mode: mode === 'real' ? 'real' : 'demo',
    realAvailable: true,
    setMode: (m) => dataModeStore.set({ mode: m === 'real' ? 'real' : 'demo' }),
  };
}
