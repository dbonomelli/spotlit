import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  ListOrdered,
  Loader2,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef } from 'react';
import type { DemoStep, StepRunState } from '../types/demo';
import { STEP_ACTIONS, hasVariables, interpolate, uid } from '../lib/demo';

interface Props {
  demoName: string;
  onDemoNameChange: (name: string) => void;
  steps: DemoStep[];
  currentIndex: number;
  stepStates: Record<string, StepRunState>;
  variables: Record<string, string>;
  compare: boolean;
  canRun: boolean;
  onChange: (steps: DemoStep[]) => void;
  onAdd: () => void;
  onRun: (index: number) => void;
  onSelect: (index: number) => void;
  onImport: (file: File) => void;
  onExport: () => void;
}

const VALUE_PLACEHOLDER: Record<string, string> = {
  type: 'Text to type, e.g. {{company_name}}',
  select: 'Option value or label',
  navigate: 'https://…',
};

export default function StepList(props: Props) {
  const { steps, currentIndex, stepStates, variables, compare } = props;
  const fileRef = useRef<HTMLInputElement>(null);

  const update = (id: string, patch: Partial<DemoStep>) =>
    props.onChange(steps.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (index: number, delta: number) => {
    const next = [...steps];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    props.onChange(next);
  };
  const duplicate = (index: number) => {
    const next = [...steps];
    next.splice(index + 1, 0, { ...steps[index], id: uid() });
    props.onChange(next);
  };

  return (
    <section className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="panel-title flex items-center gap-1.5">
          <ListOrdered className="h-3.5 w-3.5" /> Steps
        </h2>
        <div className="flex gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) props.onImport(file);
              e.target.value = '';
            }}
          />
          <button className="btn-secondary px-2 py-1 text-xs" onClick={() => fileRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" /> Import JSON
          </button>
          <button className="btn-secondary px-2 py-1 text-xs" onClick={props.onExport}>
            <Download className="h-3.5 w-3.5" /> Export JSON
          </button>
        </div>
      </div>
      <input
        className="input"
        value={props.demoName}
        onChange={(e) => props.onDemoNameChange(e.target.value)}
        placeholder="Demo name"
        aria-label="Demo name"
      />

      {steps.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-700 p-4 text-center text-xs text-slate-500">
          Launch the browsers and use <span className="text-slate-300">Pick Element</span>, add a step manually, or
          import a demo JSON.
        </p>
      )}

      <ol className="space-y-2">
        {steps.map((step, index) => {
          const run = stepStates[step.id];
          const isCurrent = index === currentIndex;
          const needsValue = step.action === 'type' || step.action === 'select' || step.action === 'navigate';
          const needsSelector = step.action !== 'navigate';
          return (
            <li
              key={step.id}
              className={`rounded-lg border bg-slate-900/60 p-3 transition-colors ${
                isCurrent ? 'border-blue-500 shadow-[0_0_0_1px_rgba(59,130,246,0.4)]' : 'border-slate-800'
              }`}
            >
              <div className="mb-2 flex items-center gap-2">
                <button
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  onClick={() => props.onSelect(index)}
                  title="Make this the next step"
                >
                  {index + 1}
                </button>
                <input
                  className="input flex-1 py-1 font-medium"
                  value={step.label}
                  placeholder="Step title"
                  onChange={(e) => update(step.id, { label: e.target.value })}
                  aria-label={`Step ${index + 1} title`}
                />
                {run?.state === 'running' && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-400" />}
                {run?.state === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                {run?.state === 'error' && (
                  <span title={run.message}>
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  </span>
                )}
              </div>

              <div className="grid grid-cols-[7.5rem_1fr] gap-2">
                <select
                  className="input py-1"
                  value={step.action}
                  onChange={(e) => update(step.id, { action: e.target.value as DemoStep['action'] })}
                  aria-label={`Step ${index + 1} action`}
                >
                  {STEP_ACTIONS.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
                {needsSelector ? (
                  <input
                    className="input py-1 font-mono text-xs"
                    value={step.selector}
                    placeholder="CSS selector"
                    onChange={(e) => update(step.id, { selector: e.target.value })}
                    aria-label={`Step ${index + 1} selector`}
                  />
                ) : (
                  <span />
                )}
                {compare && needsSelector && (
                  <>
                    <span className="self-center text-right text-[11px] font-medium text-violet-300">App B</span>
                    <input
                      className="input py-1 font-mono text-xs"
                      value={step.selectorB}
                      placeholder="Selector in app B (blank = same)"
                      onChange={(e) => update(step.id, { selectorB: e.target.value })}
                      aria-label={`Step ${index + 1} app B selector`}
                    />
                  </>
                )}
              </div>

              {needsValue && (
                <div className="mt-2">
                  <input
                    className="input py-1"
                    value={step.value}
                    placeholder={VALUE_PLACEHOLDER[step.action]}
                    onChange={(e) => update(step.id, { value: e.target.value })}
                    aria-label={`Step ${index + 1} value`}
                  />
                  {hasVariables(step.value) && (
                    <p className="mt-1 truncate text-[11px] text-slate-500">
                      → <span className="text-blue-300">{interpolate(step.value, variables)}</span>
                    </p>
                  )}
                  {compare && (
                    <input
                      className="input mt-2 py-1"
                      value={step.valueB}
                      placeholder={step.action === 'navigate' ? 'App B URL (blank = same)' : 'App B value (blank = same)'}
                      onChange={(e) => update(step.id, { valueB: e.target.value })}
                      aria-label={`Step ${index + 1} app B value`}
                    />
                  )}
                </div>
              )}

              <textarea
                className="input mt-2 resize-y py-1 text-xs"
                rows={1}
                value={step.presenterNote}
                placeholder="Presenter note shown next to the highlight (optional)"
                onChange={(e) => update(step.id, { presenterNote: e.target.value })}
                aria-label={`Step ${index + 1} presenter note`}
              />

              {run?.state === 'error' && run.message && (
                <p className="mt-1.5 rounded bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300">{run.message}</p>
              )}

              <div className="mt-2 flex items-center gap-1">
                {step.action === 'type' && (
                  <label className="mr-auto flex items-center gap-1.5 text-[11px] text-slate-400">
                    Typing delay
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      className="input w-16 px-1.5 py-0.5 text-xs"
                      value={step.typingDelayMs}
                      onChange={(e) => update(step.id, { typingDelayMs: Math.max(0, Number(e.target.value) || 0) })}
                    />
                    ms/char
                  </label>
                )}
                <div className="ml-auto flex items-center gap-0.5">
                  <button className="icon-btn" onClick={() => props.onRun(index)} disabled={!props.canRun} title="Run this step">
                    <Play className="h-4 w-4" />
                  </button>
                  <button className="icon-btn" onClick={() => move(index, -1)} disabled={index === 0} title="Move up">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button className="icon-btn" onClick={() => move(index, 1)} disabled={index === steps.length - 1} title="Move down">
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button className="icon-btn" onClick={() => duplicate(index)} title="Duplicate">
                    <Copy className="h-4 w-4" />
                  </button>
                  <button
                    className="icon-btn hover:text-rose-400"
                    onClick={() => props.onChange(steps.filter((s) => s.id !== step.id))}
                    title="Delete step"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <button className="btn-secondary w-full border-dashed" onClick={props.onAdd}>
        <Plus className="h-4 w-4" /> Add step
      </button>
    </section>
  );
}
