import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMqttManager } from './mqttClient.js';
import { TOPICS, SUBSCRIBE_TOPICS } from './mqttConfig.js';
import { STALE_MS, deriveConnection, rowsToSeries } from './mqttSource.js';

class FakeClient extends EventEmitter {
  constructor(url, opts) { super(); this.url = url; this.opts = opts; this.end = vi.fn(); this.subscribe = vi.fn((t, o, cb) => { this.subs = t; this.cb = cb; }); }
}

let clients; let t;
const makeManager = () => createMqttManager({
  connectFn: (url, opts) => { const c = new FakeClient(url, opts); clients.push(c); return c; },
  now: () => t,
});
const enc = (s) => new TextEncoder().encode(s);
beforeEach(() => { clients = []; t = Date.UTC(2026, 10, 27, 10, 0, 0); });

describe('connection lifecycle', () => {
  it('connects over wss with a per-tab client id and subscribes to environment + status only', () => {
    const m = makeManager();
    m.connect({ username: 'workwell_web', password: 'pw' });
    const c = clients[0];
    expect(c.url).toMatch(/^wss:\/\/.+:8084\/mqtt$/);
    expect(c.opts.clientId).toMatch(/^workwell_frontend_001-[0-9a-f]{6}$/);
    expect(m.getState().phase).toBe('connecting');
    c.emit('connect');
    expect(m.getState().phase).toBe('connected');
    expect(c.subscribe.mock.calls[0][0]).toEqual([...SUBSCRIBE_TOPICS]);
    expect(c.subscribe.mock.calls[0][0]).not.toContain(TOPICS.alerts);
    expect(c.subscribe.mock.calls[0][1]).toEqual({ qos: 1 });
  });

  it('never keeps the password in manager state', () => {
    const m = makeManager();
    m.connect({ username: 'workwell_web', password: 'super-secret-pw' });
    clients[0].emit('connect');
    expect(JSON.stringify(m.getState())).not.toContain('super-secret-pw');
  });

  it('is idempotent: a second connect ends the first client (no duplicates)', () => {
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    m.connect({ username: 'u', password: 'p' });
    expect(clients).toHaveLength(2);
    expect(clients[0].end).toHaveBeenCalledWith(true);
    clients[0].emit('connect'); // late event from the old client is ignored
    expect(m.getState().phase).toBe('connecting');
    expect(clients[0].opts.clientId).toBe(clients[1].opts.clientId);
  });

  it('disconnect ends the client and clears everything', () => {
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    clients[0].emit('connect');
    clients[0].emit('message', TOPICS.environment, enc('{"temp":23}'));
    m.disconnect();
    expect(clients[0].end).toHaveBeenCalledWith(true);
    expect(m.getState()).toMatchObject({ phase: 'disconnected', rows: [], lastAt: null, deviceStatus: 'unknown' });
  });

  it('StrictMode: a release followed by an immediate cancel keeps the connection; a real release closes it', () => {
    vi.useFakeTimers();
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    m.releaseOnUnmount(); m.cancelRelease();
    vi.runAllTimers();
    expect(clients[0].end).not.toHaveBeenCalled();
    m.releaseOnUnmount();
    vi.runAllTimers();
    expect(clients[0].end).toHaveBeenCalledWith(true);
    vi.useRealTimers();
  });

  it('requires username and password', () => {
    const m = makeManager();
    m.connect({ username: '', password: 'p' });
    expect(clients).toHaveLength(0);
    expect(m.getState().phase).toBe('error');
  });

  it('stops (no retry loop) when the broker refuses the credentials', () => {
    const m = makeManager();
    m.connect({ username: 'u', password: 'bad' });
    const err = Object.assign(new Error('Connection refused: Bad username or password'), { code: 4 });
    clients[0].emit('error', err);
    expect(m.getState().phase).toBe('error');
    expect(m.getState().error).toMatch(/Authentication failed/);
    expect(clients[0].end).toHaveBeenCalledWith(true);
  });

  it('keeps retrying on network errors and reports reconnecting', () => {
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    clients[0].emit('connect');
    clients[0].emit('close');
    expect(m.getState().phase).toBe('reconnecting');
    clients[0].emit('error', new Error('socket hang up'));
    expect(m.getState().phase).toBe('reconnecting');
    clients[0].emit('connect');
    expect(m.getState()).toMatchObject({ phase: 'connected', error: null });
  });

  it('reports subscription denials from the broker ACL', () => {
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    clients[0].emit('connect');
    clients[0].cb(null, [{ topic: TOPICS.environment, qos: 128 }, { topic: TOPICS.status, qos: 1 }]);
    expect(m.getState().notice).toMatch(/denied.*environment/);
  });
});

describe('message handling', () => {
  function connected() {
    const m = makeManager();
    m.connect({ username: 'u', password: 'p' });
    clients[0].emit('connect');
    return m;
  }

  it('accepts environment readings, keeps 8 rows newest first, marks the device online', () => {
    const m = connected();
    for (let i = 0; i < 10; i++) { t += 2500; clients[0].emit('message', TOPICS.environment, enc(`{"temp":${20 + i},"hum":50,"light":400,"sound":40}`)); }
    const s = m.getState();
    expect(s.rows).toHaveLength(8);
    expect(s.rows[0].temp).toBe(29);
    expect(s.lastAt).toBe(t);
    expect(s.deviceStatus).toBe('online');
  });

  it('rejects invalid readings without dropping the last good one', () => {
    const m = connected();
    clients[0].emit('message', TOPICS.environment, enc('{"temp":22}'));
    clients[0].emit('message', TOPICS.environment, enc('{"temp":500}'));
    expect(m.getState().rows).toHaveLength(1);
    expect(m.getState().notice).toMatch(/Rejected reading/);
  });

  it('handles retained status, the LWT, and a recovery by reading', () => {
    const m = connected();
    clients[0].emit('message', TOPICS.status, enc('{"status":"online","firmware":"v2.4.1","rssi":-60}'));
    expect(m.getState()).toMatchObject({ deviceStatus: 'online', device: { firmware: 'v2.4.1', rssi: -60 } });
    clients[0].emit('message', TOPICS.status, enc('offline'));
    expect(m.getState().deviceStatus).toBe('offline');
    expect(m.getState().device.firmware).toBe('v2.4.1'); // device info survives
    clients[0].emit('message', TOPICS.environment, enc('{"temp":22}'));
    expect(m.getState().deviceStatus).toBe('online');
  });

  it('ignores the alerts topic entirely', () => {
    const m = connected();
    const before = m.getState();
    clients[0].emit('message', TOPICS.alerts, enc('{"sensor":"temp","level":"critical"}'));
    expect(m.getState()).toBe(before);
  });

  it('ignores messages from a device_id that does not match', () => {
    const m = connected();
    clients[0].emit('message', TOPICS.environment, enc('{"device_id":"device02","temp":22}'));
    expect(m.getState().rows).toHaveLength(0);
  });
});

describe('rowsToSeries', () => {
  it('orders oldest→newest, fills gaps forward, duplicates a single point', () => {
    const rows = [{ temp: null, hum: 2, light: 3, sound: 4 }, { temp: 20, hum: 1, light: 3, sound: 4 }];
    const s = rowsToSeries(rows);
    expect(s.temp).toEqual([20, 20]);
    expect(s.hum).toEqual([1, 2]);
    expect(rowsToSeries([{ temp: 5, hum: null, light: null, sound: null }]).temp).toEqual([5, 5]);
    expect(rowsToSeries([]).temp).toEqual([]);
  });
});

describe('offline timeout (deriveConnection)', () => {
  const T0 = 1_000_000;
  const at = (ms, extra = {}) => deriveConnection({ phase: 'connected', deviceStatus: 'online', lastAt: T0, now: T0 + ms, ...extra });

  it('uses a 45 s timeout', () => {
    expect(STALE_MS).toBe(45_000);
  });
  it('stays online through 3 consecutive missed 10 s readings, even at exactly 45 s', () => {
    expect(at(0).connection).toBe('online');
    expect(at(30_000).connection).toBe('online'); // the old 30 s rule was already at its limit here
    expect(at(40_000).connection).toBe('online');
    expect(at(45_000).connection).toBe('online'); // boundary: not yet stale
  });
  it('goes offline just past 45 s', () => {
    expect(at(45_001)).toMatchObject({ stale: true, connection: 'offline' });
  });
  it('goes offline immediately when the device reports offline (LWT)', () => {
    expect(at(1_000, { deviceStatus: 'offline' }).connection).toBe('offline');
  });
  it('never marks stale before the first reading or while the broker is not connected', () => {
    expect(at(500_000, { lastAt: null }).connection).toBe('online');
    expect(at(500_000, { phase: 'reconnecting' })).toMatchObject({ connected: false, stale: false, connection: 'online' });
  });
});
