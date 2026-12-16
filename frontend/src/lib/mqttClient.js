import { useSyncExternalStore } from 'react';
import mqtt from 'mqtt';
import { DEVICE_ID, MQTT_URL, SUBSCRIBE_TOPICS, TOPICS, makeClientId } from './mqttConfig.js';
import { PayloadError, parseEnvironment, parseStatus } from './payloads.js';

export const HISTORY_LEN = 8;

/** phase: disconnected | connecting | connected | reconnecting | error */
const initialState = (clientId) => ({
  phase: 'disconnected',
  error: null,          // connection-level error text
  notice: null,         // last rejected payload / denied subscription (does not drop the connection)
  clientId,
  rows: [],             // newest first: { temp, hum, light, sound, at }
  lastAt: null,         // arrival time (ms) of the last accepted reading
  deviceStatus: 'unknown', // unknown | online | offline
  device: null,         // { firmware, rssi, uptimeS, ip, reportedAt }
});

// MQTT 3.1.1 CONNACK return codes
const CONNACK_ERRORS = {
  1: 'Unacceptable protocol version',
  2: 'Client ID rejected by the broker',
  3: 'Broker unavailable',
  4: 'Authentication failed — check username and password',
  5: 'Not authorized — this user or client ID is not allowed to connect',
};

/**
 * Connection manager. Lives outside React so StrictMode's double mount cannot create a second connection:
 * a connection is only ever opened by an explicit connect() call (the form's Connect button).
 *
 * SECURITY: the username and password exist only as arguments to connect() and inside the MQTT.js client
 * while it is alive. They are never stored in state, storage, or logs, and the client reference is dropped
 * on disconnect.
 *
 * @param {{ connectFn?: Function, now?: () => number }} deps  injectable for tests
 */
export function createMqttManager({ connectFn = mqtt.connect, now = Date.now } = {}) {
  const clientId = makeClientId(); // one per page load = per tab
  let state = initialState(clientId);
  let client = null;
  let releaseTimer = null;
  const listeners = new Set();

  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  function handleEnvironment(payload) {
    try {
      const r = parseEnvironment(payload, DEVICE_ID, now());
      const row = { temp: null, hum: null, light: null, sound: null, ...r.values, at: now() };
      set({
        rows: [row, ...state.rows].slice(0, HISTORY_LEN),
        lastAt: row.at,
        deviceStatus: 'online', // a reading proves the device is alive (same rule the old subscriber used)
        notice: null,
      });
    } catch (e) {
      if (!(e instanceof PayloadError)) throw e;
      set({ notice: `Rejected reading: ${e.message}` });
    }
  }

  function handleStatus(payload) {
    try {
      const s = parseStatus(payload, DEVICE_ID, now());
      set({
        deviceStatus: s.status,
        device: {
          ...(state.device ?? {}),
          ...(s.firmware ? { firmware: s.firmware } : {}),
          ...(s.rssi != null ? { rssi: s.rssi } : {}),
          ...(s.uptimeS != null ? { uptimeS: s.uptimeS } : {}),
          ...(s.ip ? { ip: s.ip } : {}),
          reportedAt: s.reportedAt,
        },
        notice: null,
      });
    } catch (e) {
      if (!(e instanceof PayloadError)) throw e;
      set({ notice: `Rejected status: ${e.message}` });
    }
  }

  function handleMessage(topic, payload) {
    if (topic === TOPICS.environment) handleEnvironment(payload);
    else if (topic === TOPICS.status) handleStatus(payload);
    // TOPICS.alerts (and anything else) is intentionally ignored: alerts are evaluated in the frontend.
  }

  function teardownClient() {
    const c = client;
    client = null; // drop the reference first: late events from c are ignored by the `client !== c` guards
    if (c) {
      try { c.end(true); } catch { /* already closed */ }
    }
  }

  function connect({ username, password }) {
    const user = String(username ?? '').trim();
    if (!user || !password) {
      set({ phase: 'error', error: 'Enter both username and password.' });
      return;
    }
    teardownClient(); // idempotent: never more than one client
    set({ ...initialState(clientId), phase: 'connecting' });

    const c = connectFn(MQTT_URL, {
      clientId,
      username: user,
      password,
      protocolVersion: 4,
      clean: true,
      keepalive: 30,
      connectTimeout: 10_000,
      reconnectPeriod: 3_000,
    });
    client = c;

    c.on('connect', () => {
      if (client !== c) return;
      set({ phase: 'connected', error: null });
      c.subscribe([...SUBSCRIBE_TOPICS], { qos: 1 }, (err, granted) => {
        if (client !== c) return;
        if (err) { set({ notice: `Subscribe failed: ${err.message}` }); return; }
        const denied = (granted ?? []).filter((g) => g.qos === 128).map((g) => g.topic);
        if (denied.length) set({ notice: `Subscription denied by the broker for: ${denied.join(', ')} (check ACL)` });
      });
    });
    c.on('message', (topic, payload) => {
      if (client !== c) return;
      handleMessage(topic, payload);
    });
    c.on('reconnect', () => {
      if (client !== c) return;
      set({ phase: 'reconnecting' });
    });
    c.on('close', () => {
      if (client !== c) return;
      if (state.phase === 'connected') set({ phase: 'reconnecting' });
    });
    c.on('error', (err) => {
      if (client !== c) return;
      const refused = typeof err?.code === 'number' && err.code > 0 && /refused/i.test(err.message ?? '');
      if (refused) {
        // The broker rejected us: stop instead of retrying with the same credentials.
        teardownClient();
        set({ phase: 'error', error: CONNACK_ERRORS[err.code] ?? `Connection refused (${err.code})` });
      } else {
        set({ error: err?.message || 'Cannot reach the broker' });
      }
    });
  }

  /** Close the connection, drop credentials, clear all received data. */
  function disconnect() {
    teardownClient();
    set(initialState(clientId));
  }

  // Unmount cleanup, StrictMode-safe: the simulated unmount is cancelled by the immediate remount.
  function releaseOnUnmount() {
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(disconnect, 0);
  }
  function cancelRelease() { clearTimeout(releaseTimer); }

  const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
  const getState = () => state;

  return { connect, disconnect, releaseOnUnmount, cancelRelease, subscribe, getState, handleMessage };
}

export const mqttManager = createMqttManager();

export const connectMqtt = (creds) => mqttManager.connect(creds);
export const disconnectMqtt = () => mqttManager.disconnect();
export const useMqttState = () => useSyncExternalStore(mqttManager.subscribe, mqttManager.getState, mqttManager.getState);
