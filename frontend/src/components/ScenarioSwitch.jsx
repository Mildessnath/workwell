import { Link } from 'react-router-dom';
import { SCENARIOS, useSensors } from '../lib/sensorSource.jsx';

const PHASE_TEXT = {
  disconnected: 'Not connected · Connect in Settings',
  connecting: 'Connecting to EMQX…',
  reconnecting: 'Reconnecting to EMQX…',
  error: 'EMQX connection failed',
};

function LiveChip({ compact }) {
  const { source } = useSensors();
  const time = source.lastAt ? new Date(source.lastAt).toLocaleTimeString([], { hour12: false }) : null;
  const connected = source.phase === 'connected';
  const bad = source.phase === 'error' || (!connected && !!source.error);
  const text = connected
    ? (time ? `Live · EMQX · last reading ${time}` : 'Live · EMQX · waiting for first reading')
    : (source.phase === 'error' && source.error) ? `EMQX: ${source.error}` : (PHASE_TEXT[source.phase] ?? PHASE_TEXT.disconnected);
  const tone = bad ? 'bg-coral-soft text-coral-ink border-coral'
    : connected ? 'bg-mint-soft text-mint-ink border-mint' : 'bg-slate-100 text-slate-700 border-slate-300';
  const cls = `inline-flex items-center gap-2 rounded-full border-2 font-mono font-bold max-w-full truncate ${tone} ${compact ? 'px-3 py-1 text-[10px]' : 'px-4 py-2 text-xs'}`;
  const dot = <span className={`w-2 h-2 rounded-full shrink-0 ${bad ? 'bg-coral-ink' : connected ? 'bg-mint-ink animate-pulse' : 'bg-slate-400'}`} />;
  if (!connected) {
    return (
      <Link to="/settings" role="status" title={`${text} — open Settings`} className={cls}>
        {dot}<span className="truncate">{text}</span>
      </Link>
    );
  }
  return (
    <span role="status" title={text} className={cls}>
      {dot}<span className="truncate">{text}</span>
    </span>
  );
}

/** DEMO: scenario switch that drives the simulated stream. REAL: live source status chip. */
export default function ScenarioSwitch({ compact = false }) {
  const { scenario, setScenario, isDemo } = useSensors();
  if (!isDemo) return <LiveChip compact={compact} />;
  if (compact) {
    return (
      <div className="flex flex-col gap-1.5" role="group" aria-labelledby="sim-label-m">
        <span id="sim-label-m" className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Simulate a state · Demo</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {SCENARIOS.map((s) => (
            <button key={s.key} type="button" onClick={() => setScenario(s.key)} aria-pressed={scenario === s.key}
              className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${scenario === s.key ? 'bg-electric text-white' : 'bg-white text-muted'}`}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 bg-white border-2 border-lilac p-1.5 rounded-full" role="group" aria-labelledby="sim-label-d">
      <span id="sim-label-d" className="pl-2.5 pr-1 text-[10px] font-extrabold uppercase tracking-wider text-muted" title="Demo only: drive the simulated sensors through each state">Simulate</span>
      {SCENARIOS.map((s) => (
        <button key={s.key} type="button" onClick={() => setScenario(s.key)} aria-pressed={scenario === s.key}
          className={`rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${scenario === s.key ? 'bg-electric text-white' : 'text-muted hover:text-ink'}`}>
          {s.label}
        </button>
      ))}
    </div>
  );
}
