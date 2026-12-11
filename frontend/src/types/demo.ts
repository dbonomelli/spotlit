export type StepAction = 'type' | 'click' | 'select' | 'highlight_only' | 'navigate';

export interface DemoStep {
  id: string;
  order: number;
  label: string;
  selector: string;
  /** Compare mode: selector used in app B (blank = same as `selector`). */
  selectorB: string;
  action: StepAction;
  value: string;
  /** Compare mode: value used in app B (blank = same as `value`). */
  valueB: string;
  presenterNote: string;
  typingDelayMs: number;
}

export type LaunchMode = 'cross' | 'compare' | 'single';
export type BrowserChannel = 'chrome' | 'msedge';

/** cross: one app in Chrome + Edge. compare: app A vs app B. single: one app in one browser. */
export interface SessionConfig {
  mode: LaunchMode;
  urlA: string;
  urlB: string;
  browserA: BrowserChannel;
  browserB: BrowserChannel;
}

export interface LaunchTarget {
  side: string;
  channel: BrowserChannel;
  url: string;
}

export interface Variable {
  id: string;
  key: string;
  value: string;
}

/** Shape of the exported / imported `.json` demo file. */
export interface DemoScript {
  spotlitVersion: 1;
  name: string;
  targetUrl: string;
  mode?: LaunchMode;
  targetUrlB?: string;
  browsers?: { A: BrowserChannel; B: BrowserChannel };
  variables: Record<string, string>;
  steps: DemoStep[];
}

export interface BrowserInfo {
  channel: string;
  side: string;
  label: string;
  url: string | null;
}

export interface ServerStatus {
  launched: boolean;
  pickMode: boolean;
  mode: LaunchMode;
  browsers: BrowserInfo[];
  running: boolean;
  runningIndex: number | null;
  autoplay: boolean;
}

export interface BrowserResult {
  browser: string;
  ok: boolean;
  error?: string;
}

export interface PickedElementMeta {
  tag: string;
  type: string;
  id: string;
  name: string;
  placeholder: string;
  ariaLabel: string;
  labelText: string;
  text: string;
  url: string;
}

export type LogLevel = 'info' | 'success' | 'warning' | 'error';

export type ServerMessage =
  | ({ type: 'status' } & ServerStatus)
  | { type: 'element_picked'; browser: string; side: string | null; selector: string; meta: PickedElementMeta }
  | { type: 'step_started'; index: number; stepId: string | null }
  | { type: 'step_result'; index: number; stepId: string | null; ok: boolean; results: BrowserResult[]; error?: string }
  | { type: 'autoplay_finished'; completed: boolean }
  | { type: 'log'; level: LogLevel; message: string };

export type ClientMessage =
  | { type: 'launch'; mode: LaunchMode; targets: LaunchTarget[] }
  | { type: 'close' }
  | { type: 'navigate'; urls: Record<string, string> }
  | { type: 'pick_mode'; enabled: boolean }
  | { type: 'clear_highlights' }
  | { type: 'run_step'; step: DemoStep; index: number; variables: Record<string, string> }
  | { type: 'autoplay'; steps: DemoStep[]; startIndex: number; variables: Record<string, string>; delayMs: number }
  | { type: 'stop' }
  | { type: 'get_status' };

export type StepRunState = { state: 'running' | 'ok' | 'error'; message?: string };

export interface LogEntry {
  id: number;
  level: LogLevel;
  message: string;
  time: string;
}
