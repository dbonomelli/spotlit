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
import type { ServerStatus } from '../types/demo';

interface Props {
  connected: boolean;
  status: ServerStatus;
  targetUrl: string;
  onTargetUrlChange: (url: string) => void;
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

  return (
    <section className="space-y-3 border-b border-slate-800 p-4">
      <div className="flex items-center justify-between">
        <h2 className="panel-title">Browser session</h2>
        <div className="flex gap-1.5">
          {status.browsers.map((b) => (
            <span key={b.channel} className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
              {b.label}
            </span>
          ))}
        </div>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (status.launched) props.onNavigate();
          else props.onLaunch();
        }}
      >
        <div className="relative flex-1">
          <Globe className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-500" />
          <input
            className="input pl-8"
            placeholder="https://staging.example.com"
            value={props.targetUrl}
            onChange={(e) => props.onTargetUrlChange(e.target.value)}
            aria-label="Target URL"
          />
        </div>
        {status.launched ? (
          <>
            <button type="submit" className="btn-secondary" disabled={!connected || busy || !props.targetUrl}>
              Go
            </button>
            <button type="button" className="btn-secondary" onClick={props.onClose} disabled={!connected || busy} title="Close browsers">
              <Power className="h-4 w-4" />
            </button>
          </>
        ) : (
          <button type="submit" className="btn-primary" disabled={!connected || busy}>
            <Rocket className="h-4 w-4" /> Launch Browsers
          </button>
        )}
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <button
          className={status.pickMode ? 'btn bg-amber-500 text-slate-950 hover:bg-amber-400' : 'btn-secondary'}
          onClick={props.onTogglePick}
          disabled={!ready || busy}
          title="Click elements in either browser to capture them as steps"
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
