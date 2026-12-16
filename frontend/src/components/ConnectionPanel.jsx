import { useState } from 'react';
import { connectMqtt, disconnectMqtt, useMqttState } from '../lib/mqttClient.js';
import { DEFAULT_USERNAME, MQTT_HOST, MQTT_PATH, MQTT_PORT } from '../lib/mqttConfig.js';
import { dataModeStore } from '../lib/dataMode.js';

const PHASE = {
  disconnected: { text: 'Disconnected', cls: 'bg-slate-200 text-slate-700' },
  connecting: { text: 'Connecting…', cls: 'bg-butter text-butter-ink' },
  connected: { text: 'Connected', cls: 'bg-mint text-mint-ink' },
  reconnecting: { text: 'Reconnecting…', cls: 'bg-butter text-butter-ink' },
  error: { text: 'Failed', cls: 'bg-coral-soft text-coral-ink' },
};

/**
 * Runtime EMQX connection form. The password lives only in this component's state until submit, is cleared
 * immediately after, and is never written to storage, logs, or the build.
 */
export default function ConnectionPanel({ compact = false }) {
  const m = useMqttState();
  const [username, setUsername] = useState(DEFAULT_USERNAME);
  const [password, setPassword] = useState('');
  const active = m.phase === 'connecting' || m.phase === 'connected' || m.phase === 'reconnecting';
  const badge = PHASE[m.phase] ?? PHASE.disconnected;

  const submit = (e) => {
    e.preventDefault();
    connectMqtt({ username, password });
    setPassword('');
    dataModeStore.set({ mode: 'real' });
  };

  const field = 'w-full rounded-full border-2 border-lilac bg-white px-4 py-2.5 text-sm font-semibold text-ink placeholder:text-muted/70 focus:border-electric focus:ring-electric';
  const btn = 'rounded-full px-4 py-2.5 text-xs font-bold transition-colors';

  return (
    <div className={`flex flex-col ${compact ? 'gap-2.5' : 'gap-3'}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={`font-display text-ink ${compact ? 'text-base' : 'text-xl'}`}>EMQX Connection</h2>
        <span role="status" aria-live="polite" className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${badge.cls}`}>{badge.text}</span>
      </div>
      <div className="font-mono text-[11px] text-muted flex flex-col gap-1">
        <div className="flex justify-between gap-3"><span>Broker</span><span className="text-ink font-semibold truncate">{MQTT_HOST}</span></div>
        <div className="flex justify-between gap-3"><span>Transport</span><span className="text-ink font-semibold">WSS :{MQTT_PORT}{MQTT_PATH}</span></div>
        <div className="flex justify-between gap-3"><span>Client ID</span><span className="text-ink font-semibold truncate">{m.clientId}</span></div>
      </div>

      {active ? (
        <button type="button" onClick={disconnectMqtt} className={`${btn} bg-white border-2 border-lilac text-electric hover:bg-lilac-soft`}>
          Disconnect
        </button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-2" autoComplete="off">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-ink">Username</span>
            <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false}
              autoCapitalize="none" className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-ink">Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off"
              placeholder="Kept in memory only" className={field} />
          </label>
          <button type="submit" disabled={!username.trim() || !password}
            className={`${btn} bg-electric text-white shadow-sm disabled:opacity-40 disabled:cursor-not-allowed`}>
            Connect
          </button>
        </form>
      )}

      {m.error && <p role="alert" className="text-xs font-bold text-coral-ink">{m.error}</p>}
      {m.notice && <p className="text-xs font-semibold text-muted">{m.notice}</p>}
      <p className="text-[11px] text-muted font-semibold">
        Credentials are never stored — reloading the page disconnects. Readings live in memory only.
      </p>
    </div>
  );
}
