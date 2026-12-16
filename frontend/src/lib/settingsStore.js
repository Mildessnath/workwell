import { createMemoryStore } from './memoryStore.js';
import { DEFAULT_THRESHOLDS, RECOMMENDED_THRESHOLDS } from './environment.js';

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
/** Switch temperature and light to the recommended two-sided bands; humidity, noise and toggles are untouched. */
export const applyRecommended = () => settingsStore.set({ ...RECOMMENDED_THRESHOLDS });
