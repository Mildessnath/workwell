import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, classify, evaluateSensor } from './environment.js';

// Port of AlertLogicTests: the frontend evaluator is the single source of alert logic now.
const T = DEFAULT_THRESHOLDS; // maxTemp 26.5, minLux 300, maxHum 60, maxNoise 58

describe('evaluateSensor', () => {
  it('matches the old subscriber rules', () => {
    expect(evaluateSensor('temp', 26.5, T)).toBe('near');     // equal to max is not a violation
    expect(evaluateSensor('light', 199, T)).toBe('critical'); // 101 lx below min
    expect(evaluateSensor('hum', 60.5, T)).toBe('warning');
    expect(evaluateSensor('sound', 66, T)).toBe('critical');  // +8 dBA
    expect(evaluateSensor('temp', 23, T)).toBe('ok');
    expect(evaluateSensor('light', 330, T)).toBe('dim');
    expect(evaluateSensor('temp', null, T)).toBe('none');
  });
});

describe('classify', () => {
  const ok = { temp: 23, hum: 48, light: 435, sound: 42 };
  it('maps connection and data presence to states', () => {
    expect(classify({ connection: 'offline', readings: ok }, T).state).toBe('offline');
    expect(classify({ connection: 'online', readings: null }, T).state).toBe('nodata');
    expect(classify({ connection: 'online', readings: ok }, T).state).toBe('normal');
  });
  it('raises alerts that follow the thresholds immediately', () => {
    const r = { ...ok, temp: 27.5 };
    expect(classify({ connection: 'online', readings: r }, T).state).toBe('warning');
    expect(classify({ connection: 'online', readings: r }, { ...T, maxTemp: 30 }).state).toBe('normal');
    expect(classify({ connection: 'online', readings: { ...r, sound: 70 } }, T).alerts[0].level).toBe('critical');
  });
});

// ---- Recommended two-sided thresholds -------------------------------------------------
import { RECOMMENDED_THRESHOLDS, isRecommended, tipFor } from './environment.js';
import { DEFAULT_SETTINGS, applyRecommended, resetSettings, settingsStore } from './settingsStore.js';

const R = { ...DEFAULT_THRESHOLDS, ...RECOMMENDED_THRESHOLDS };
const lvl = (k, v) => evaluateSensor(k, v, R);
const levelOf = (v) => (v === 'ok' ? 'normal' : v);

describe('recommended temperature band (°C)', () => {
  it.each([
    [22.0, 'critical'], [21.9, 'critical'], [22.1, 'warning'], [24.4, 'warning'], [24.5, 'normal'],
    [26.5, 'normal'], [26.6, 'warning'], [29.0, 'warning'], [29.1, 'critical'],
  ])('%s -> %s', (v, want) => expect(levelOf(lvl('temp', v))).toBe(want));
});

describe('recommended light band (lux)', () => {
  it.each([
    [189, 'critical'], [190, 'warning'], [299, 'warning'], [300, 'normal'], [750, 'normal'],
    [751, 'warning'], [2000, 'warning'], [2001, 'critical'],
  ])('%s -> %s', (v, want) => expect(levelOf(lvl('light', v))).toBe(want));
});

describe('two-sided alerts and state', () => {
  const base = { temp: 25, hum: 48, light: 400, sound: 42 };
  const run = (patch) => classify({ connection: 'online', readings: { ...base, ...patch } }, R);
  it('says which side was violated', () => {
    expect(run({ temp: 21.0 }).alerts[0].text).toBe('Temperature 21.0°C is below 22.0°C');
    expect(run({ temp: 23.0 }).alerts[0].text).toBe('Temperature 23.0°C is below 24.5°C');
    expect(run({ temp: 27.5 }).alerts[0].text).toBe('Temperature 27.5°C is above 26.5°C');
    expect(run({ temp: 30 }).alerts[0].text).toBe('Temperature 30.0°C is above 29.0°C');
    expect(run({ light: 100 }).alerts[0].text).toBe('Ambient Light 100 lx is below 190 lx');
    expect(run({ light: 2500 }).alerts[0].text).toBe('Ambient Light 2500 lx is above 2000 lx');
  });
  it('maps levels to app states and has no near/dim hints inside the band', () => {
    expect(run({}).state).toBe('normal');
    expect(run({ temp: 26.5 }).state).toBe('normal');
    expect(run({ light: 300 }).state).toBe('normal');
    expect(run({ temp: 23 }).state).toBe('warning');
    expect(run({ temp: 21 }).state).toBe('critical');
    expect(run({ light: 800 }).state).toBe('warning');
    expect(run({ light: 3000 }).state).toBe('critical');
  });
  it('tips mention the correct side', () => {
    const env = run({ temp: 21 });
    expect(tipFor(env, { ...base, temp: 21 }, R)).toContain('is below your 22.0°C limit');
  });
  it('blank critical fields fall back to the default margin', () => {
    const c = { ...R, critMinTemp: null, critMaxTemp: null };
    expect(evaluateSensor('temp', 28.0, c)).toBe('warning');  // 26.5 + 1.5 = 28.0 (critical only above)
    expect(evaluateSensor('temp', 28.1, c)).toBe('critical');
    expect(evaluateSensor('temp', 23.0, c)).toBe('critical'); // 24.5 - 1.5 = 23.0 (critical at or below)
    expect(evaluateSensor('temp', 23.0, { ...c, critMinTemp: 22 })).toBe('warning');
    expect(evaluateSensor('temp', 22.9, c)).toBe('critical');
  });
});

describe('original defaults are unchanged', () => {
  it('stay one-sided with near/dim hints', () => {
    expect(DEFAULT_THRESHOLDS.minTemp).toBeNull();
    expect(DEFAULT_THRESHOLDS.maxLux).toBeNull();
    expect(evaluateSensor('temp', 10, T)).toBe('ok');    // no lower bound by default
    expect(evaluateSensor('light', 5000, T)).toBe('ok'); // no upper bound by default
    expect(isRecommended(T)).toBe(false);
  });
});

describe('Apply recommended / Reset Defaults', () => {
  it('applies only temp+light bands, then reset restores the original defaults', () => {
    settingsStore.set({ maxHum: 55, maxNoise: 50 });
    applyRecommended();
    const s = settingsStore.get();
    expect(isRecommended(s)).toBe(true);
    expect(s.maxHum).toBe(55); expect(s.maxNoise).toBe(50);
    resetSettings();
    expect(settingsStore.get()).toEqual(DEFAULT_SETTINGS);
    expect(isRecommended(settingsStore.get())).toBe(false);
  });
});
