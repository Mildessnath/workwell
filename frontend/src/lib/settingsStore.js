import { createMemoryStore } from './memoryStore.js';
import { DEFAULT_THRESHOLDS } from './environment.js';

export const DEFAULT_SETTINGS = Object.freeze({
  ...DEFAULT_THRESHOLDS,
  ledPulse: true,
  chime: false,
  nightDim: true,
});

// Memory-only: changes apply immediately to frontend alert evaluation and reset to defaults on page refresh.
export const settingsStore = createMemoryStore(DEFAULT_SETTINGS);
export const useSettings = settingsStore.useStore;
export const resetSettings = () => settingsStore.set({ ...DEFAULT_SETTINGS });
