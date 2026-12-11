import { useCallback, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import BrowserViewport from './components/BrowserViewport';
import ControlHeader from './components/ControlHeader';
import StepList from './components/StepList';
import VariablesBar from './components/VariablesBar';
import { useDemoSocket } from './hooks/useDemoSocket';
import {
  downloadJson,
  newStep,
  parseScript,
  recordToVariables,
  slugify,
  stepFromPick,
  toScript,
  uid,
  variablesToRecord,
  withOrder,
} from './lib/demo';
import type { DemoStep, LogEntry, LogLevel, ServerMessage, StepRunState, Variable } from './types/demo';

const LOG_COLORS: Record<LogLevel, string> = {
  info: 'text-slate-400',
  success: 'text-emerald-400',
  warning: 'text-amber-400',
  error: 'text-rose-400',
};

export default function App() {
  const [demoName, setDemoName] = useState('Untitled demo');
  const [targetUrl, setTargetUrl] = useState('http://localhost:8000/sample');
  const [variables, setVariables] = useState<Variable[]>([{ id: uid(), key: 'company_name', value: 'Acme Corp' }]);
  const [steps, setStepsState] = useState<DemoStep[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [stepStates, setStepStates] = useState<Record<string, StepRunState>>({});
  const [autoplayDelayMs, setAutoplayDelayMs] = useState(1500);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logId = useRef(0);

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
          const step = stepFromPick(msg.selector, msg.meta);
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
      setTargetUrl(script.targetUrl);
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
    downloadJson(`${slugify(demoName)}.json`, toScript(demoName, targetUrl, variables, steps));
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
              targetUrl={targetUrl}
              onTargetUrlChange={setTargetUrl}
              currentIndex={currentIndex}
              stepCount={steps.length}
              autoplayDelayMs={autoplayDelayMs}
              onAutoplayDelayChange={setAutoplayDelayMs}
              onLaunch={() => send({ type: 'launch', url: targetUrl })}
              onClose={() => send({ type: 'close' })}
              onNavigate={() => send({ type: 'navigate', url: targetUrl })}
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
              canRun={connected && status.launched && !status.running && !status.autoplay}
              onChange={editSteps}
              onAdd={() => setSteps((prev) => [...prev, newStep({ label: `Step ${prev.length + 1}` })])}
              onRun={runStep}
              onSelect={setCurrentIndex}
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
          <BrowserViewport pickMode={status.pickMode} />
        </main>
      </div>
    </div>
  );
}
