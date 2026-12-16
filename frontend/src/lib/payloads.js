/**
 * Payload validation for the WorkWell MQTT topics. Pure functions, no I/O.
 * JavaScript port of the former backend/mqtt_subscriber/workwell_mqtt/payloads.py — same rules.
 * Sensor values are keyed by the frontend sensor keys: temp | hum | light | sound.
 */

export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
export const MAX_PAST_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// sensor key -> [accepted payload keys, min, max]
const ENV_FIELDS = {
  temp: [['temperature_c', 'temperature', 'temp'], -40, 85],
  hum: [['humidity_pct', 'humidity', 'hum'], 0, 100],
  light: [['light_lux', 'light', 'lux'], 0, 120000],
  sound: [['noise_dba', 'noise', 'sound', 'dba'], 0, 140],
};

const SENSOR_ALIASES = {
  temp: 'temp', temperature: 'temp', temperature_c: 'temp',
  hum: 'hum', humidity: 'hum', humidity_pct: 'hum',
  light: 'light', lux: 'light', light_lux: 'light',
  sound: 'sound', noise: 'sound', noise_dba: 'sound',
};

export class PayloadError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PayloadError';
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Raw MQTT payload (Uint8Array/Buffer or string) -> parsed JSON, or the bare text when not JSON. */
function decode(raw) {
  let text;
  if (typeof raw === 'string') {
    if (new TextEncoder().encode(raw).length > MAX_PAYLOAD_BYTES) throw new PayloadError(`payload too large (${raw.length} bytes)`);
    text = raw;
  } else {
    if (raw.length > MAX_PAYLOAD_BYTES) throw new PayloadError(`payload too large (${raw.length} bytes)`);
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    } catch {
      throw new PayloadError('payload is not UTF-8');
    }
  }
  text = text.trim();
  if (!text) throw new PayloadError('empty payload');
  try {
    return JSON.parse(text);
  } catch {
    return text; // bare strings are allowed for status ("online"/"offline")
  }
}

function toNumber(v, name) {
  if (typeof v !== 'number') throw new PayloadError(`${name} must be a number`);
  if (!Number.isFinite(v)) throw new PayloadError(`${name} must be finite`);
  return v;
}

/** ISO-8601 or epoch seconds/ms. Falls back to `now` (a ms epoch) when missing or implausible. */
export function parseTimestamp(v, now) {
  const fallback = (note) => ({ at: now, note });
  if (v === undefined || v === null) return fallback('no device timestamp');
  let ms;
  if (typeof v === 'number') {
    ms = v > 1e11 ? v : v * 1000;
  } else if (typeof v === 'string') {
    let s = v.trim().replace(' ', 'T');
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) s += 'Z'; // naive timestamps are UTC, as in the Python version
    ms = Date.parse(s);
  } else {
    return fallback('unsupported timestamp type');
  }
  if (!Number.isFinite(ms)) return fallback('unparseable device timestamp');
  if (ms > now + MAX_FUTURE_SKEW_MS) return fallback('device clock ahead');
  if (ms < now - MAX_PAST_AGE_MS) return fallback('device clock behind (NTP not synced?)');
  return { at: ms, note: null };
}

function checkDevice(obj, expected) {
  const dev = obj.device_id;
  if (dev !== undefined && dev !== null && dev !== expected) {
    throw new PayloadError(`device_id ${JSON.stringify(dev)} does not match topic device ${JSON.stringify(expected)}`);
  }
}

/** -> { deviceId, at (ms), values: {temp?,hum?,light?,sound?}, seq, clockNote } */
export function parseEnvironment(raw, deviceId, now = Date.now()) {
  const obj = decode(raw);
  if (!isObject(obj)) throw new PayloadError('environment payload must be a JSON object');
  checkDevice(obj, deviceId);
  const values = {};
  for (const [sensor, [keys, lo, hi]] of Object.entries(ENV_FIELDS)) {
    const key = keys.find((k) => k in obj && obj[k] !== null);
    if (key === undefined) continue;
    const f = toNumber(obj[key], key);
    if (!(f >= lo && f <= hi)) throw new PayloadError(`${key}=${f} outside sensor range [${lo}, ${hi}]`);
    values[sensor] = Math.round(f * 100) / 100;
  }
  if (!Object.keys(values).length) throw new PayloadError('no sensor values in environment payload');
  const seq = obj.seq ?? null;
  if (seq !== null && (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0)) {
    throw new PayloadError('seq must be a non-negative integer');
  }
  const { at, note } = parseTimestamp(obj.ts ?? obj.timestamp, now);
  return { deviceId, at, values, seq, clockNote: note };
}

/** -> { deviceId, status, reportedAt, rssi, ip, uptimeS, firmware, reason } */
export function parseStatus(raw, deviceId, now = Date.now()) {
  let obj = decode(raw);
  if (typeof obj === 'string') obj = { status: obj };
  if (!isObject(obj)) throw new PayloadError('status payload must be a JSON object or a string');
  checkDevice(obj, deviceId);
  const status = String(obj.status ?? '').trim().toLowerCase();
  if (status !== 'online' && status !== 'offline') throw new PayloadError("status must be 'online' or 'offline'");
  let rssi = obj.rssi ?? null;
  if (rssi !== null) {
    rssi = Math.trunc(toNumber(rssi, 'rssi'));
    if (rssi < -120 || rssi > 0) rssi = null;
  }
  let uptimeS = obj.uptime_s ?? null;
  if (uptimeS !== null) {
    uptimeS = Math.trunc(toNumber(uptimeS, 'uptime_s'));
    if (uptimeS < 0) throw new PayloadError('uptime_s must be >= 0');
  }
  const str = (v, n) => (v ? String(v).slice(0, n) : null);
  const { at } = parseTimestamp(obj.ts, now);
  return {
    deviceId, status, reportedAt: at, rssi, uptimeS,
    ip: str(obj.ip, 45), firmware: str(obj.firmware, 40), reason: str(obj.reason, 120),
  };
}

/**
 * Device-published alert. NOT used by the app yet (the /alerts topic is ignored; alerts are evaluated in the
 * frontend). Kept, with tests, so the contract is ready if the topic is ever consumed.
 */
export function parseAlert(raw, deviceId) {
  const obj = decode(raw);
  if (!isObject(obj)) throw new PayloadError('alert payload must be a JSON object');
  checkDevice(obj, deviceId);
  const sensor = SENSOR_ALIASES[String(obj.sensor ?? '').trim().toLowerCase()];
  if (!sensor) throw new PayloadError('sensor must be one of temp, hum, light, sound');
  const level = String(obj.level ?? '').trim().toLowerCase();
  if (level !== 'warning' && level !== 'critical') throw new PayloadError("level must be 'warning' or 'critical'");
  const value = obj.value != null ? toNumber(obj.value, 'value') : null;
  const threshold = obj.threshold != null ? toNumber(obj.threshold, 'threshold') : null;
  const message = String(obj.message || `${sensor} ${level} reported by device`).trim().slice(0, 500);
  return { deviceId, sensor, level, message, value, threshold };
}
