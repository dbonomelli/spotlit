import { ExternalLink, RefreshCw } from 'lucide-react';
import { useState } from 'react';

function vncUrl(): string {
  const configured = import.meta.env.VITE_NOVNC_URL as string | undefined;
  if (configured) return configured;
  return '/novnc/vnc.html?autoconnect=true&resize=scale&reconnect=true&show_dot=true&path=novnc/websockify';
}

import type { BrowserInfo } from '../types/demo';

const POSITIONS = ['left', 'right'];

export default function BrowserViewport({ pickMode, browsers }: { pickMode: boolean; browsers: BrowserInfo[] }) {
  const [reloadKey, setReloadKey] = useState(0);
  const src = vncUrl();

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 text-xs text-slate-400">
        <span className="font-medium text-slate-300">Live browsers</span>
        {browsers.length > 0 && (
          <span>
            {browsers.length === 1
              ? `${browsers[0].label} (full width)`
              : browsers.map((b, i) => `${b.label} (${POSITIONS[i] ?? i + 1})`).join(' · ')}
          </span>
        )}
        {pickMode && (
          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300">
            Pick mode: click an element in a browser
          </span>
        )}
        <div className="ml-auto flex gap-1">
          <button className="icon-btn" onClick={() => setReloadKey((k) => k + 1)} title="Reconnect viewer">
            <RefreshCw className="h-4 w-4" />
          </button>
          <a className="icon-btn" href={src} target="_blank" rel="noreferrer" title="Open viewer in new tab">
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
      <div className={`relative flex-1 bg-black ${pickMode ? 'ring-2 ring-inset ring-amber-400' : ''}`}>
        <iframe key={reloadKey} title="Live browser viewport" src={src} className="absolute inset-0 h-full w-full border-0" />
      </div>
    </div>
  );
}
