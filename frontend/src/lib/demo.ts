import type {
  BrowserChannel,
  DemoScript,
  DemoStep,
  LaunchMode,
  LaunchTarget,
  PickedElementMeta,
  SessionConfig,
  StepAction,
  Variable,
} from '../types/demo';

export const STEP_ACTIONS: { value: StepAction; label: string }[] = [
  { value: 'type', label: 'Type' },
  { value: 'click', label: 'Click' },
  { value: 'select', label: 'Select' },
  { value: 'highlight_only', label: 'Highlight only' },
  { value: 'navigate', label: 'Navigate' },
];

export const DEFAULT_TYPING_DELAY_MS = 40;

export const LAUNCH_MODES: { value: LaunchMode; label: string; hint: string }[] = [
  { value: 'cross', label: 'Cross-browser', hint: 'One app in Chrome (left) and Edge (right)' },
  { value: 'compare', label: 'Compare apps', hint: 'App A (left) vs app B (right), e.g. legacy vs modernized' },
  { value: 'single', label: 'Single', hint: 'One app in one browser, full width' },
];

export const BROWSERS: { value: BrowserChannel; label: string }[] = [
  { value: 'chrome', label: 'Chrome' },
  { value: 'msedge', label: 'Edge' },
];

export const DEFAULT_SESSION: SessionConfig = {
  mode: 'cross',
  urlA: 'http://localhost:8000/sample',
  urlB: 'http://localhost:8000/sample-v2',
  browserA: 'chrome',
  browserB: 'chrome',
};

export function launchTargets(cfg: SessionConfig): LaunchTarget[] {
  if (cfg.mode === 'single') return [{ side: 'A', channel: cfg.browserA, url: cfg.urlA }];
  if (cfg.mode === 'compare')
    return [
      { side: 'A', channel: cfg.browserA, url: cfg.urlA },
      { side: 'B', channel: cfg.browserB, url: cfg.urlB },
    ];
  return [
    { side: 'A', channel: 'chrome', url: cfg.urlA },
    { side: 'B', channel: 'msedge', url: cfg.urlA },
  ];
}

export const navigateUrls = (cfg: SessionConfig): Record<string, string> =>
  cfg.mode === 'compare' ? { A: cfg.urlA, B: cfg.urlB } : { A: cfg.urlA };

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function newStep(partial: Partial<DemoStep> = {}): DemoStep {
  return {
    id: uid(),
    order: 0,
    label: '',
    selector: '',
    selectorB: '',
    action: 'highlight_only',
    value: '',
    valueB: '',
    presenterNote: '',
    typingDelayMs: DEFAULT_TYPING_DELAY_MS,
    ...partial,
  };
}

export const withOrder = (steps: DemoStep[]): DemoStep[] => steps.map((s, i) => ({ ...s, order: i + 1 }));

export function variablesToRecord(vars: Variable[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of vars) if (v.key.trim()) out[v.key.trim()] = v.value;
  return out;
}

export const recordToVariables = (rec: Record<string, string>): Variable[] =>
  Object.entries(rec).map(([key, value]) => ({ id: uid(), key, value: String(value) }));

export const VARIABLE_PATTERN = /\{\{\s*([\w.-]+)\s*\}\}/g;

export const interpolate = (text: string, vars: Record<string, string>) =>
  text.replace(VARIABLE_PATTERN, (match, key: string) => (key in vars ? vars[key] : match));

export const hasVariables = (text: string) => /\{\{\s*[\w.-]+\s*\}\}/.test(text);

export function stepFromPick(selector: string, meta: PickedElementMeta): DemoStep {
  const tag = meta.tag;
  const inputType = meta.type.toLowerCase();
  let action: StepAction = 'click';
  if (tag === 'select') action = 'select';
  else if (tag === 'textarea' || meta.tag === 'input') {
    action = ['button', 'submit', 'checkbox', 'radio', 'reset', 'image', 'file'].includes(inputType) ? 'click' : 'type';
  }
  const name = meta.labelText || meta.ariaLabel || meta.placeholder || meta.text || meta.name || meta.id || tag;
  const verb = action === 'type' ? 'Enter' : action === 'select' ? 'Choose' : 'Click';
  return newStep({
    label: `${verb} ${name}`.slice(0, 80),
    selector,
    action,
    value: '',
  });
}

export function toScript(name: string, session: SessionConfig, vars: Variable[], steps: DemoStep[]): DemoScript {
  return {
    spotlitVersion: 1,
    name,
    targetUrl: session.urlA,
    mode: session.mode,
    targetUrlB: session.urlB,
    browsers: { A: session.browserA, B: session.browserB },
    variables: variablesToRecord(vars),
    steps: withOrder(steps),
  };
}

const ACTIONS = new Set<StepAction>(STEP_ACTIONS.map((a) => a.value));

export function parseScript(raw: unknown): DemoScript {
  if (!raw || typeof raw !== 'object') throw new Error('File is not a JSON object');
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.steps)) throw new Error('Missing "steps" array');

  const variables: Record<string, string> = {};
  if (obj.variables && typeof obj.variables === 'object' && !Array.isArray(obj.variables)) {
    for (const [k, v] of Object.entries(obj.variables as Record<string, unknown>)) variables[k] = String(v ?? '');
  }

  const steps = (obj.steps as Record<string, unknown>[])
    .map((s, i) => {
      if (!s || typeof s !== 'object') throw new Error(`Step ${i + 1} is not an object`);
      const action = String(s.action ?? 'highlight_only') as StepAction;
      if (!ACTIONS.has(action)) throw new Error(`Step ${i + 1} has unknown action "${action}"`);
      const delay = Number(s.typingDelayMs);
      return newStep({
        id: typeof s.id === 'string' && s.id ? s.id : uid(),
        order: Number.isFinite(Number(s.order)) ? Number(s.order) : i + 1,
        label: String(s.label ?? ''),
        selector: String(s.selector ?? ''),
        selectorB: String(s.selectorB ?? ''),
        action,
        value: String(s.value ?? ''),
        valueB: String(s.valueB ?? ''),
        presenterNote: String(s.presenterNote ?? ''),
        typingDelayMs: Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_TYPING_DELAY_MS,
      });
    })
    .sort((a, b) => a.order - b.order);

  return {
    spotlitVersion: 1,
    name: typeof obj.name === 'string' ? obj.name : 'Untitled demo',
    targetUrl: typeof obj.targetUrl === 'string' ? obj.targetUrl : '',
    mode: LAUNCH_MODES.some((m) => m.value === obj.mode) ? (obj.mode as LaunchMode) : undefined,
    targetUrlB: typeof obj.targetUrlB === 'string' ? obj.targetUrlB : undefined,
    browsers: parseBrowsers(obj.browsers),
    variables,
    steps: withOrder(steps),
  };
}

const isChannel = (v: unknown): v is BrowserChannel => BROWSERS.some((b) => b.value === v);

function parseBrowsers(raw: unknown): DemoScript['browsers'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const { A, B } = raw as Record<string, unknown>;
  return isChannel(A) && isChannel(B) ? { A, B } : undefined;
}

/** Session settings from an imported script; missing fields keep the current settings. */
export const sessionFromScript = (script: DemoScript, current: SessionConfig): SessionConfig => ({
  mode: script.mode ?? current.mode,
  urlA: script.targetUrl || current.urlA,
  urlB: script.targetUrlB ?? current.urlB,
  browserA: script.browsers?.A ?? current.browserA,
  browserB: script.browsers?.B ?? current.browserB,
});

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'spotlit-demo';
