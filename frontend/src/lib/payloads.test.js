import { describe, expect, it } from 'vitest';
import { PayloadError, parseAlert, parseEnvironment, parseStatus } from './payloads.js';

// Port of backend/mqtt_subscriber/tests/test_payloads.py
const NOW = Date.UTC(2026, 10, 27, 10, 0, 0);
const DEV = 'device01';
const enc = (s) => new TextEncoder().encode(s);

describe('parseEnvironment', () => {
  it('parses a full payload', () => {
    const r = parseEnvironment(enc('{"device_id":"device01","ts":"2026-11-27T09:59:58Z","temperature_c":23.4,"humidity_pct":48,"light_lux":435,"noise_dba":42.1,"seq":7}'), DEV, NOW);
    expect(r.values).toEqual({ temp: 23.4, hum: 48, light: 435, sound: 42.1 });
    expect(r.at).toBe(NOW - 2000);
    expect(r.clockNote).toBeNull();
    expect(r.seq).toBe(7);
  });

  it('accepts short keys and epoch milliseconds', () => {
    const ms = NOW - 1000;
    const r = parseEnvironment(enc(`{"temp":22,"hum":50,"lux":300,"sound":40,"ts":${ms}}`), DEV, NOW);
    expect(r.at).toBe(ms);
    expect(Object.keys(r.values).sort()).toEqual(['hum', 'light', 'sound', 'temp']);
  });

  it('accepts epoch seconds', () => {
    expect(parseEnvironment(enc(`{"temp":22,"ts":${(NOW - 3000) / 1000}}`), DEV, NOW).at).toBe(NOW - 3000);
  });

  it('treats a naive ISO timestamp as UTC', () => {
    expect(parseEnvironment(enc('{"temp":22,"ts":"2026-11-27T09:59:00"}'), DEV, NOW).at).toBe(NOW - 60000);
  });

  it('falls back to receive time for an unsynced clock', () => {
    const r = parseEnvironment(enc('{"temp":22,"ts":0}'), DEV, NOW);
    expect(r.at).toBe(NOW);
    expect(r.clockNote).not.toBeNull();
  });

  it('falls back when the device clock is ahead or the timestamp is unusable', () => {
    expect(parseEnvironment(enc(`{"temp":22,"ts":${NOW + 10 * 60000}}`), DEV, NOW).clockNote).toMatch(/ahead/);
    expect(parseEnvironment(enc('{"temp":22,"ts":"soon"}'), DEV, NOW).clockNote).toMatch(/unparseable/);
    expect(parseEnvironment(enc('{"temp":22,"ts":true}'), DEV, NOW).clockNote).toMatch(/unsupported/);
    expect(parseEnvironment(enc('{"temp":22}'), DEV, NOW).clockNote).toMatch(/no device timestamp/);
  });

  it('accepts a partial payload and null sensors', () => {
    expect(parseEnvironment(enc('{"light_lux":120}'), DEV, NOW).values).toEqual({ light: 120 });
    expect(parseEnvironment(enc('{"temp":22,"hum":null}'), DEV, NOW).values).toEqual({ temp: 22 });
  });

  it('rounds to 2 decimals and accepts boundary values', () => {
    expect(parseEnvironment(enc('{"temp":23.456}'), DEV, NOW).values.temp).toBe(23.46);
    expect(parseEnvironment(enc('{"temp":-40,"hum":100,"light":0,"sound":140}'), DEV, NOW).values).toEqual({ temp: -40, hum: 100, light: 0, sound: 140 });
  });

  it('accepts string input as well as bytes', () => {
    expect(parseEnvironment('{"temp":22}', DEV, NOW).values).toEqual({ temp: 22 });
  });

  it.each([
    ['empty', ''],
    ['not json', 'not json'],
    ['array', '[1,2]'],
    ['no values', '{}'],
    ['string value', '{"temp":"hot"}'],
    ['bool value', '{"temp":true}'],
    ['temp out of range', '{"temp":200}'],
    ['hum below range', '{"hum":-1}'],
    ['NaN', '{"temp":NaN}'],
    ['wrong device', '{"device_id":"device02","temp":22}'],
    ['negative seq', '{"temp":22,"seq":-1}'],
    ['fractional seq', '{"temp":22,"seq":1.5}'],
    ['oversize', `{"temp":22}${' '.repeat(5000)}`],
  ])('rejects %s', (_n, p) => {
    expect(() => parseEnvironment(enc(p), DEV, NOW)).toThrow(PayloadError);
  });

  it('rejects non-UTF-8 bytes', () => {
    expect(() => parseEnvironment(new Uint8Array([0xff, 0xfe, 0x7b]), DEV, NOW)).toThrow(/UTF-8/);
  });
});

describe('parseStatus', () => {
  it('parses the bare LWT string', () => {
    expect(parseStatus(enc('offline'), DEV, NOW).status).toBe('offline');
    expect(parseStatus(enc('ONLINE'), DEV, NOW).status).toBe('online');
    expect(parseStatus(enc('"offline"'), DEV, NOW).status).toBe('offline');
  });

  it('parses a JSON status', () => {
    const s = parseStatus(enc('{"status":"online","rssi":-61,"firmware":"v2.4.1","uptime_s":120,"ip":"192.168.1.20"}'), DEV, NOW);
    expect([s.status, s.rssi, s.firmware, s.uptimeS, s.ip]).toEqual(['online', -61, 'v2.4.1', 120, '192.168.1.20']);
  });

  it('drops an implausible rssi and rejects bad status / uptime', () => {
    expect(parseStatus(enc('{"status":"online","rssi":50}'), DEV, NOW).rssi).toBeNull();
    expect(() => parseStatus(enc('{"status":"sleeping"}'), DEV, NOW)).toThrow(PayloadError);
    expect(() => parseStatus(enc('{"status":"online","uptime_s":-1}'), DEV, NOW)).toThrow(PayloadError);
    expect(() => parseStatus(enc('[1]'), DEV, NOW)).toThrow(PayloadError);
    expect(() => parseStatus(enc('{"status":"online","device_id":"x"}'), DEV, NOW)).toThrow(PayloadError);
  });
});

describe('parseAlert (reserved: the alerts topic is currently ignored)', () => {
  it('parses and normalizes', () => {
    const a = parseAlert(enc('{"sensor":"temperature","level":"critical","value":29.1,"threshold":26.5}'), DEV);
    expect([a.sensor, a.level, a.value]).toEqual(['temp', 'critical', 29.1]);
  });
  it('rejects unknown sensor and level', () => {
    expect(() => parseAlert(enc('{"sensor":"co2","level":"warning"}'), DEV)).toThrow(PayloadError);
    expect(() => parseAlert(enc('{"sensor":"temp","level":"info"}'), DEV)).toThrow(PayloadError);
  });
});

// The real ESP32 payload (device01, every 10 s, QoS 0, retain off) — see docs/ESP32_INTEGRATION.md
describe('ESP32 firmware payload', () => {
  const NOW_ESP = Date.parse('2026-12-16T11:30:03+07:00');
  const esp = (over = {}) => enc(JSON.stringify({
    message_id: 'device01-1781583000-1', device_id: 'device01', timestamp: '2026-12-16T11:30:00+07:00',
    temperature: 27.4, humidity: 55.3, light: 320, noise: 45, ...over,
  }));

  it('is accepted exactly as the sketch sends it (+07:00 offset honoured)', () => {
    const r = parseEnvironment(esp(), DEV, NOW_ESP);
    expect(r.values).toEqual({ temp: 27.4, hum: 55.3, light: 320, sound: 45 });
    expect(r.at).toBe(Date.parse('2026-12-16T04:30:00Z'));
    expect(r.clockNote).toBeNull();
  });

  it('ignores message_id (any format or length) — there is no dedupe', () => {
    expect(parseEnvironment(esp({ message_id: 'x'.repeat(300) }), DEV, NOW_ESP).values.temp).toBe(27.4);
    expect(parseEnvironment(esp({ message_id: undefined }), DEV, NOW_ESP).values.temp).toBe(27.4);
  });

  it.each([
    ['noise at the ESP32 clamp minimum', { noise: 30 }, { sound: 30 }],
    ['noise at the ESP32 clamp maximum', { noise: 110 }, { sound: 110 }],
    ['light of 0 lx (dark room)', { light: 0 }, { light: 0 }],
    ['negative temperature', { temperature: -5.5 }, { temp: -5.5 }],
    ['temperature at the sensor floor', { temperature: -40 }, { temp: -40 }],
    ['humidity 0 and 100', { humidity: 100 }, { hum: 100 }],
    ['high light (BH1750 max range)', { light: 65535 }, { light: 65535 }],
  ])('accepts %s', (_n, over, expected) => {
    expect(parseEnvironment(esp(over), DEV, NOW_ESP).values).toMatchObject(expected);
  });

  it('accepts a failed sensor sent as null or omitted, and keeps the others', () => {
    expect(parseEnvironment(esp({ temperature: null, humidity: null }), DEV, NOW_ESP).values).toEqual({ light: 320, sound: 45 });
    const omitted = JSON.parse(new TextDecoder().decode(esp()));
    delete omitted.temperature; delete omitted.humidity;
    expect(parseEnvironment(enc(JSON.stringify(omitted)), DEV, NOW_ESP).values).toEqual({ light: 320, sound: 45 });
  });

  it('rejects the whole message when a sensor is the string "nan" or a bare NaN literal', () => {
    expect(() => parseEnvironment(esp({ temperature: 'nan' }), DEV, NOW_ESP)).toThrow(/temperature must be a number/);
    expect(() => parseEnvironment(enc('{"device_id":"device01","temperature":nan,"light":320}'), DEV, NOW_ESP)).toThrow(PayloadError);
    expect(() => parseEnvironment(enc('{"device_id":"device01","temperature":NaN,"light":320}'), DEV, NOW_ESP)).toThrow(PayloadError);
  });

  it('rejects values outside the sensor range', () => {
    expect(() => parseEnvironment(esp({ noise: 141 }), DEV, NOW_ESP)).toThrow(/outside sensor range/);
    expect(() => parseEnvironment(esp({ humidity: 100.5 }), DEV, NOW_ESP)).toThrow(/outside sensor range/);
    expect(() => parseEnvironment(esp({ light: -1 }), DEV, NOW_ESP)).toThrow(/outside sensor range/);
    expect(() => parseEnvironment(esp({ temperature: 85.1 }), DEV, NOW_ESP)).toThrow(/outside sensor range/);
  });

  it('replaces a timestamp that has no UTC offset (treated as UTC => 7 h ahead) with the receive time', () => {
    const r = parseEnvironment(esp({ timestamp: '2026-12-16T11:30:00' }), DEV, NOW_ESP);
    expect(r.at).toBe(NOW_ESP);
    expect(r.clockNote).toMatch(/ahead/);
  });

  it('accepts the status messages the sketch publishes, including the Last Will', () => {
    expect(parseStatus(enc('{"device_id":"device01","status":"online"}'), DEV, NOW_ESP).status).toBe('online');
    expect(parseStatus(enc('{"device_id":"device01","status":"offline"}'), DEV, NOW_ESP).status).toBe('offline');
  });
});
