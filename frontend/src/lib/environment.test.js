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
