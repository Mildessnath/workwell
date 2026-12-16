/**
 * Non-secret EMQX connection settings. Username and password are NEVER configured here:
 * they are typed into the connection form at runtime and kept in memory only.
 */
const env = import.meta.env;
const clean = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

export const MQTT_HOST = clean(env.VITE_MQTT_HOST, 'l369c661.ala.asia-southeast1.emqxsl.com');
export const MQTT_PORT = Number(clean(env.VITE_MQTT_PORT, '8084')) || 8084;
export const MQTT_PATH = clean(env.VITE_MQTT_PATH, '/mqtt');
export const MQTT_URL = `wss://${MQTT_HOST}:${MQTT_PORT}${MQTT_PATH.startsWith('/') ? '' : '/'}${MQTT_PATH}`;
export const DEFAULT_USERNAME = 'workwell_web';

const rawDevice = clean(env.VITE_WORKWELL_DEVICE_ID, 'device01');
export const DEVICE_ID = /^[a-z0-9_-]{1,64}$/.test(rawDevice) ? rawDevice : 'device01';

export const TOPICS = Object.freeze({
  environment: `workwell/${DEVICE_ID}/environment`,
  status: `workwell/${DEVICE_ID}/status`,
  // Documented for future use. The frontend does not subscribe to it and ignores anything received on it.
  alerts: `workwell/${DEVICE_ID}/alerts`,
});

/** Topics the frontend actually subscribes to. */
export const SUBSCRIBE_TOPICS = Object.freeze([TOPICS.environment, TOPICS.status]);

const CLIENT_ID_PREFIX = clean(env.VITE_MQTT_CLIENT_ID_PREFIX, 'workwell_frontend_001');

/** `<prefix>-<6 hex>`. Generated once per page load, so every tab has its own client ID. */
export function makeClientId() {
  const bytes = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return `${CLIENT_ID_PREFIX}-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
