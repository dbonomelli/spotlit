import {
  Crosshair,
  Eraser,
  Globe,
  Loader2,
  Pause,
  Play,
  Power,
  RotateCcw,
  Rocket,
  SkipForward,
} from 'lucide-react';
import { BROWSERS, LAUNCH_MODES } from '../lib/demo';
import type { BrowserChannel, ServerStatus, SessionConfig } from '../types/demo';

interface Props {
  connected: boolean;
  status: ServerStatus;
  session: SessionConfig;
  onSessionChange: (session: SessionConfig) => void;
  currentIndex: number;
  stepCount: number;
  autoplayDelayMs: number;
  onAutoplayDelayChange: (ms: number) => void;
  onLaunch: () => void;
  onClose: () => void;
  onNavigate: () => void;
  onTogglePick: () => void;
  onNext: () => void;
  onAutoplay: () => void;
  onStop: () => void;
  onReset: () => void;
  onClearHighlights: () => void;
}

export default function ControlHeader(props: Props) {
  const { connected, status, currentIndex, stepCount } = props;
  const busy = status.running || status.autoplay;
  const ready = connected && status.launched;
  const finished = currentIndex >= stepCount;
  const session = props.session;
  const mode = status.launched ? status.mode : session.mode;
  const set = (patch: Partial<SessionConfig>) => props.onSessionChange({ ...session, ...patch });
  const urlsReady = !!session.urlA.trim() && (mode !== 'compare' || !!session.urlB.trim());

  const targetRow = (side: 'A' | 'B') => {
    const urlKey = side === 'A' ? 'urlA' : 'urlB';
    const browserKey = side === 'A' ? 'browserA' : 'browserB';
    return (
      <div className="flex gap-2">
        {mode === 'compare' && (
          <span className="flex w-6 shrink-0 items-center justify-center rounded bg-violet-500/20 text-xs font-bold text-violet-300">
            {side}
          </span>
        )}
        {mode !== 'cross' && (
          <select
            className="input w-24 shrink-0 py-1"
            value={session[browserKey]}
            onChange={(e) => set({ [browserKey]: e.target.value as BrowserChannel })}
            disabled={status.launched}
            aria-label={`App ${side} browser`}
          >
            {BROWSERS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        )}
        <div className="relative flex-1">
          <Globe className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-500" />
          <input
            className="input pl-8"
            placeholder={side === 'A' ? 'https://staging.example.com' : 'https://modernized.example.com'}
            value={session[urlKey]}
            onChange={(e) => set({ [urlKey]: e.target.value })}
            aria-label={mode === 'compare' ? `App ${side} URL` : 'Target URL'}
          />
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-3 border-b border-slate-800 p-4">
      <div className="flex items-center justify-between">
        <h2 className="panel-title">Browser session</h2>
        <div className="flex gap-1.5">
          {status.browsers.map((b) => (
            <span key={b.side} className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
              {b.label}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900/70 p-1" role="radiogroup" aria-label="Launch mode">
        {LAUNCH_MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            title={status.launched ? 'Close the browsers to change mode' : m.hint}
            disabled={status.launched}
            onClick={() => set({ mode: m.value })}
            className={`rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
              mode === m.value ? 'bg-blue-600 text-white' : 'text-slate-400 hover:bg-slate-800 enabled:hover:text-slate-200'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="-mt-1 text-[11px] text-slate-500">{LAUNCH_MODES.find((m) => m.value === mode)?.hint}</p>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (status.launched) props.onNavigate();
          else props.onLaunch();
        }}
      >
        {targetRow('A')}
        {mode === 'compare' && targetRow('B')}
        <div className="flex justify-end gap-2">
          {status.launched ? (
            <>
              <button type="submit" className="btn-secondary" disabled={!connected || busy || !urlsReady}>
                Go
              </button>
              <button type="button" className="btn-secondary" onClick={props.onClose} disabled={!connected || busy} title="Close browsers">
                <Power className="h-4 w-4" /> Close
              </button>
            </>
          ) : (
            <button type="submit" className="btn-primary" disabled={!connected || busy || !urlsReady}>
              <Rocket className="h-4 w-4" /> {mode === 'single' ? 'Launch Browser' : 'Launch Browsers'}
            </button>
          )}
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <button
          className={status.pickMode ? 'btn bg-amber-500 text-slate-950 hover:bg-amber-400' : 'btn-secondary'}
          onClick={props.onTogglePick}
          disabled={!ready || busy}
          title={
            mode === 'compare'
              ? 'Click in app A to add a step; click the matching element in app B to set its app B selector'
              : 'Click elements in a browser to capture them as steps'
          }
        >
          <Crosshair className="h-4 w-4" /> {status.pickMode ? 'Picking… (stop)' : 'Pick Element'}
        </button>
        <button className="btn-secondary" onClick={props.onClearHighlights} disabled={!ready}>
          <Eraser className="h-4 w-4" /> Clear Highlights
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-900/70 p-2">
        <button className="btn-primary" onClick={props.onNext} disabled={!ready || busy || finished || stepCount === 0}>
          {status.running && !status.autoplay ? <Loader2 className="h-4 w-4 animate-spin" /> : <SkipForward className="h-4 w-4" />}
          Next Step
        </button>
        {status.autoplay ? (
          <button className="btn-danger" onClick={props.onStop}>
            <Pause className="h-4 w-4" /> Stop
          </button>
        ) : (
          <button className="btn-secondary" onClick={props.onAutoplay} disabled={!ready || busy || finished || stepCount === 0}>
            <Play className="h-4 w-4" /> Auto-Play All
          </button>
        )}
        <button className="btn-secondary" onClick={props.onReset} disabled={busy} title="Back to step 1">
          <RotateCcw className="h-4 w-4" />
        </button>
        <span className="ml-auto text-xs text-slate-400">
          {stepCount === 0 ? 'No steps' : finished ? 'Demo complete' : `Step ${currentIndex + 1} of ${stepCount}`}
        </span>
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-400">
        Auto-play pause between steps
        <input
          type="number"
          min={0}
          step={250}
          className="input w-24 py-1"
          value={props.autoplayDelayMs}
          onChange={(e) => props.onAutoplayDelayChange(Math.max(0, Number(e.target.value) || 0))}
        />
        ms
      </label>
    </section>
  );
}
