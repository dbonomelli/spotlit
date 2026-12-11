import { useCallback, useEffect, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import BrowserViewport from './components/BrowserViewport';
import ControlHeader from './components/ControlHeader';
import StepList from './components/StepList';
import VariablesBar from './components/VariablesBar';
import { useDemoSocket } from './hooks/useDemoSocket';
import {
  DEFAULT_SESSION,
  downloadJson,
  launchTargets,
  navigateUrls,
  newStep,
  parseScript,
  recordToVariables,
  sessionFromScript,
  slugify,
  stepFromPick,
  toScript,
  uid,
  variablesToRecord,
  withOrder,
} from './lib/demo';
import type { DemoStep, LogEntry, LogLevel, ServerMessage, SessionConfig, StepRunState, Variable } from './types/demo';

const LOG_COLORS: Record<LogLevel, string> = {
  info: 'text-slate-400',
  success: 'text-emerald-400',
  warning: 'text-amber-400',
  error: 'text-rose-400',
};

export default function App() {
  const [demoName, setDemoName] = useState('Untitled demo');
  const [session, setSession] = useState<SessionConfig>(DEFAULT_SESSION);
  const [variables, setVariables] = useState<Variable[]>([{ id: uid(), key: 'company_name', value: 'Acme Corp' }]);
  const [steps, setStepsState] = useState<DemoStep[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [stepStates, setStepStates] = useState<Record<string, StepRunState>>({});
  const [autoplayDelayMs, setAutoplayDelayMs] = useState(1500);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logId = useRef(0);
  // Compare mode: an app B pick fills `selectorB` of the last app A pick, else of the selected step.
  const lastPickedId = useRef<string | null>(null);
  const live = useRef({ steps, currentIndex, mode: DEFAULT_SESSION.mode });

  const setSteps = useCallback((next: DemoStep[] | ((prev: DemoStep[]) => DemoStep[])) => {
    setStepsState((prev) => withOrder(typeof next === 'function' ? next(prev) : next));
  }, []);

  const addLog = useCallback((level: LogLevel, message: string) => {
    logId.current += 1;
    const entry = { id: logId.current, level, message, time: new Date().toLocaleTimeString() };
    setLogs((prev) => [...prev.slice(-99), entry]);
  }, []);

  const onMessage = useCallback(
    (msg: ServerMessage) => {
      switch (msg.type) {
        case 'element_picked': {
          const { steps: current, currentIndex: index, mode } = live.current;
          if (mode === 'compare' && msg.side === 'B') {
            const target = current.find((s) => s.id === lastPickedId.current) ?? current[index];
            if (target) {
              setSteps((prev) => prev.map((s) => (s.id === target.id ? { ...s, selectorB: msg.selector } : s)));
              addLog('success', `App B selector for step ${target.order}: ${msg.selector}`);
            } else {
              const step = { ...stepFromPick(msg.selector, msg.meta), selector: '', selectorB: msg.selector };
              lastPickedId.current = step.id;
              setSteps((prev) => [...prev, step]);
              addLog('warning', `Added a step with only an app B selector (${msg.selector}); pick it in app A too.`);
            }
            break;
          }
          const step = stepFromPick(msg.selector, msg.meta);
          const bOnly = current.find((s) => s.id === lastPickedId.current && !s.selector && s.selectorB);
          if (mode === 'compare' && bOnly) {
            setSteps((prev) => prev.map((s) => (s.id === bOnly.id ? { ...s, selector: msg.selector } : s)));
            addLog('success', `App A selector for step ${bOnly.order}: ${msg.selector}`);
            break;
          }
          lastPickedId.current = step.id;
          setSteps((prev) => [...prev, step]);
          addLog('success', `Captured ${msg.selector} from ${msg.browser}`);
          break;
        }
        case 'step_started':
          if (msg.stepId) setStepStates((prev) => ({ ...prev, [msg.stepId!]: { state: 'running' } }));
          break;
        case 'step_result': {
          const failures = msg.results.filter((r) => !r.ok).map((r) => `${r.browser}: ${r.error}`);
          const message = msg.error ?? (failures.join(' · ') || undefined);
          if (msg.stepId) setStepStates((prev) => ({ ...prev, [msg.stepId!]: { state: msg.ok ? 'ok' : 'error', message } }));
          if (msg.ok) setCurrentIndex(msg.index + 1);
          else if (msg.error) addLog('error', `Step ${msg.index + 1}: ${msg.error}`);
          break;
        }
        case 'autoplay_finished':
          setStepStates((prev) =>
            Object.fromEntries(Object.entries(prev).filter(([, run]) => run.state !== 'running')),
          );
          addLog(msg.completed ? 'success' : 'info', msg.completed ? 'Auto-play finished.' : 'Auto-play ended.');
          break;
        case 'log':
          addLog(msg.level, msg.message);
          break;
      }
    },
    [addLog, setSteps],
  );

  const { connected, status, send } = useDemoSocket(onMessage);
  live.current = { steps, currentIndex, mode: status.mode };

  // After a page reload, show the mode and browsers of the session that is already running.
  const browserA = status.browsers.find((b) => b.side === 'A')?.channel;
  const browserB = status.browsers.find((b) => b.side === 'B')?.channel;
  useEffect(() => {
    if (!status.launched) return;
    // Cross-browser always uses the fixed pair; don't overwrite the Compare/Single choices with it.
    if (status.mode === 'cross') return setSession((prev) => ({ ...prev, mode: 'cross' }));
    setSession((prev) => ({
      ...prev,
      mode: status.mode,
      browserA: (browserA as SessionConfig['browserA']) ?? prev.browserA,
      browserB: (browserB as SessionConfig['browserB']) ?? prev.browserB,
    }));
  }, [status.launched, status.mode, browserA, browserB]);
  const compare = status.launched ? status.mode === 'compare' : session.mode === 'compare';
  const vars = variablesToRecord(variables);

  const runStep = (index: number) => {
    const step = steps[index];
    if (!step) return;
    setCurrentIndex(index);
    send({ type: 'run_step', step, index, variables: vars });
  };

  // Keep the playhead on the same step when steps are reordered or deleted.
  const editSteps = (next: DemoStep[]) => {
    const currentId = steps[currentIndex]?.id;
    const moved = currentId ? next.findIndex((s) => s.id === currentId) : -1;
    if (moved >= 0) setCurrentIndex(moved);
    else if (currentIndex >= steps.length) {
      const firstNew = next.findIndex((s) => !steps.some((o) => o.id === s.id));
      setCurrentIndex(firstNew >= 0 ? firstNew : next.length);
    }
    else {
      const removedBefore = steps.slice(0, currentIndex).filter((s) => !next.some((n) => n.id === s.id)).length;
      setCurrentIndex(Math.min(currentIndex - removedBefore, next.length));
    }
    setSteps(next);
  };

  const reset = () => {
    setCurrentIndex(0);
    setStepStates({});
    if (status.launched) send({ type: 'clear_highlights' });
  };

  const importFile = async (file: File) => {
    try {
      const script = parseScript(JSON.parse(await file.text()));
      setDemoName(script.name);
      setSession((prev) => sessionFromScript(script, prev));
      if (status.launched && script.mode && script.mode !== status.mode)
        addLog('warning', `This demo uses ${script.mode} mode. Close and relaunch the browsers to play it that way.`);
      setVariables(recordToVariables(script.variables));
      setSteps(script.steps);
      setCurrentIndex(0);
      setStepStates({});
      addLog('success', `Imported "${script.name}" (${script.steps.length} steps).`);
    } catch (err) {
      addLog('error', `Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const exportFile = () => {
    downloadJson(`${slugify(demoName)}.json`, toScript(demoName, session, variables, steps));
    addLog('info', `Exported ${steps.length} steps.`);
  };

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2">
        <div className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-blue-600/20">
            <span className="h-3 w-3 rounded-full border-2 border-blue-400" />
          </span>
          Spotlit
        </div>
        <span className="text-xs text-slate-500">Live demo runner</span>
        <span
          className={`ml-auto flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ${
            connected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
          }`}
        >
          <Radio className="h-3 w-3" /> {connected ? 'Engine connected' : 'Engine offline'}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[30rem] shrink-0 flex-col border-r border-slate-800 bg-slate-950">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ControlHeader
              connected={connected}
              status={status}
              session={session}
              onSessionChange={setSession}
              currentIndex={currentIndex}
              stepCount={steps.length}
              autoplayDelayMs={autoplayDelayMs}
              onAutoplayDelayChange={setAutoplayDelayMs}
              onLaunch={() => send({ type: 'launch', mode: session.mode, targets: launchTargets(session) })}
              onClose={() => send({ type: 'close' })}
              onNavigate={() => send({ type: 'navigate', urls: navigateUrls({ ...session, mode: status.mode }) })}
              onTogglePick={() => send({ type: 'pick_mode', enabled: !status.pickMode })}
              onNext={() => runStep(currentIndex)}
              onAutoplay={() =>
                send({ type: 'autoplay', steps, startIndex: currentIndex, variables: vars, delayMs: autoplayDelayMs })
              }
              onStop={() => send({ type: 'stop' })}
              onReset={reset}
              onClearHighlights={() => send({ type: 'clear_highlights' })}
            />
            <VariablesBar variables={variables} onChange={setVariables} />
            <StepList
              demoName={demoName}
              onDemoNameChange={setDemoName}
              steps={steps}
              currentIndex={currentIndex}
              stepStates={stepStates}
              variables={vars}
              compare={compare}
              canRun={connected && status.launched && !status.running && !status.autoplay}
              onChange={editSteps}
              onAdd={() => setSteps((prev) => [...prev, newStep({ label: `Step ${prev.length + 1}` })])}
              onRun={runStep}
              onSelect={(index) => {
                lastPickedId.current = null;
                setCurrentIndex(index);
              }}
              onImport={importFile}
              onExport={exportFile}
            />
          </div>
          <div className="h-28 shrink-0 overflow-y-auto border-t border-slate-800 bg-slate-900/60 px-3 py-2 font-mono text-[11px]">
            {logs.length === 0 ? (
              <p className="text-slate-600">Activity log</p>
            ) : (
              [...logs].reverse().map((l) => (
                <div key={l.id} className={LOG_COLORS[l.level]}>
                  <span className="text-slate-600">{l.time}</span> {l.message}
                </div>
              ))
            )}
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <BrowserViewport pickMode={status.pickMode} browsers={status.browsers} />
        </main>
      </div>
    </div>
  );
}
