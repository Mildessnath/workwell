import { useEffect, useMemo, useState } from 'react';
import { HISTORY_LEN, useMqttState } from './mqttClient.js';
import { SENSOR_ORDER } from './environment.js';

// The ESP32 publishes every 10 s at QoS 0 (no redelivery), so a single lost message is normal.
// 45 s = 4.5 intervals: tolerates up to 3 consecutive lost/late readings before showing Offline.
// With the 5 s re-check tick below, Offline appears 45–50 s after the last reading.
export const STALE_MS = 45_000;

/** Pure connection/staleness rule (exported for tests). */
export function deriveConnection({ phase, deviceStatus, lastAt, now }) {
  const connected = phase === 'connected';
  const stale = connected && lastAt != null && now - lastAt > STALE_MS;
  const connection = connected && (deviceStatus === 'offline' || stale) ? 'offline' : 'online';
  return { connected, stale, connection };
}

/** Newest-first rows -> fixed-length series per sensor (gaps filled forward). */
export function rowsToSeries(rowsNewestFirst) {
  const rowsAsc = [...rowsNewestFirst].reverse();
  const out = {};
  for (const k of SENSOR_ORDER) {
    const vals = rowsAsc.map((r) => r[k]);
    let last = vals.find((v) => v != null) ?? null;
    const filled = vals.map((v) => (v == null ? last : (last = v)));
    const s = filled.slice(-HISTORY_LEN);
    out[k] = s.length === 1 ? [s[0], s[0]] : s;
  }
  return out;
}

/**
 * Live data from EMQX (via the in-memory connection manager), same output shape as the DEMO source:
 * { connection, readings, series }. Idle when `enabled` is false (DEMO mode).
 *
 *  - broker not connected, or connected but nothing received yet  -> readings null  => "No Data"
 *  - device reported offline (LWT) or no reading for STALE_MS (45 s) -> connection 'offline'
 */
export function useMqttSource(enabled) {
  const m = useMqttState();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!enabled || m.phase !== 'connected') return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [enabled, m.phase]);

  return useMemo(() => {
    const { connected, connection } = deriveConnection({ phase: m.phase, deviceStatus: m.deviceStatus, lastAt: m.lastAt, now });
    const latest = m.rows[0];
    const readings = connected && connection === 'online' && latest
      ? { temp: latest.temp, hum: latest.hum, light: latest.light, sound: latest.sound }
      : null;
    return {
      connection,
      readings,
      series: rowsToSeries(m.rows),
      lastAt: m.lastAt,
      phase: m.phase,
      error: m.error,
      notice: m.notice,
      device: m.device,
      deviceStatus: m.deviceStatus,
      clientId: m.clientId,
    };
  }, [m, now]);
}
