# Spotlit

Spotlit is a local-first live demo runner. You build a step-by-step script against a real web app, feed it your own input values, and play it back in **Google Chrome and Microsoft Edge at the same time**. Each step gets a spotlight highlight and a presenter callout.

Three launch modes:

| Mode | Left | Right | Use it for |
| ---- | ---- | ----- | ---------- |
| **Cross-browser** | App in Chrome | Same app in Edge | Showing one app works the same in both browsers |
| **Compare apps** | App A (Chrome or Edge) | App B (Chrome or Edge) | Legacy vs modernized, staging vs production |
| **Single** | One app in Chrome or Edge, full width | | A plain one-browser demo |

- No database, no API keys. Scripts live in the browser tab and are saved/loaded as `.json` files.
- No browser extensions. Both browsers run inside Docker on a virtual display, and the control panel embeds them through noVNC.
- One tab (`http://localhost:3000`) to build, control and watch the demo.

## Quick start

```bash
docker compose up --build
```

Open <http://localhost:3000>.

1. Choose a mode and click **Launch Browsers**. In Cross-browser mode, Chrome opens on the left and Edge on the right, both at the target URL. The default target is a bundled sample form at `http://localhost:8000/sample`. Its "modernized" twin, with different selectors, is at `/sample-v2`.
2. Click **Pick Element**, then click inputs or buttons in a browser. Each click adds a step with a generated selector. Click the button again to stop picking.
3. Edit each step's action, value (supports `{{variables}}`), presenter note and typing speed.
4. Set values in the **Variables** panel, e.g. `company_name = Acme Corp`.
5. Use **Next Step** to present step by step, or **Auto-Play All**. Use **Clear Highlights** / reset to start over.
6. Use **Export JSON** to save the script and **Import JSON** to load it again. Try [`examples/sample-demo.json`](examples/sample-demo.json), or [`examples/compare-demo.json`](examples/compare-demo.json) for Compare mode.

### Compare apps

Both apps run the same steps at the same time. The two apps usually have different page structure, so each step has an optional **App B** selector and value. Leave either blank to reuse app A's. A Navigate step's App B value is app B's URL.

While picking in Compare mode, a click in app A adds a step. A click in app B sets the App B selector of the step you just picked in app A. If you have since selected another step by clicking its number, the click sets that step's App B selector instead.

The URL fields accept any page. The browsers run inside Docker, so `localhost` means the container. To demo an app running on your machine, use `http://host.docker.internal:<port>`.

> The image installs Google Chrome and Microsoft Edge, which ship for `linux/amd64` only. On Apple Silicon, Docker runs them under emulation, which is slower.

## Ports

| Port | Service |
| ---- | ------- |
| 3000 | Control panel (React, served by nginx; proxies `/ws`, `/api` and `/novnc/` to the backend) |
| 8000 | Backend (FastAPI + WebSocket + Playwright), sample page at `/sample` |
| 6080 | noVNC viewer for the virtual display (also available at `http://localhost:3000/novnc/vnc.html`) |

Ports are bound to `127.0.0.1` only, because the control panel and the noVNC viewer have no authentication. Set `BIND_ADDRESS=0.0.0.0` only on a trusted network. Host ports can be changed with `FRONTEND_PORT`, `BACKEND_PORT` and `NOVNC_PORT`, e.g. `NOVNC_PORT=6081 docker compose up --build`. The control panel reaches noVNC through its own proxy, so changing these ports needs no other changes.

## Step format

```json
{
  "id": "step-company",
  "order": 1,
  "label": "Enter Enterprise Account Name",
  "selector": "[data-testid=\"company-name\"]",
  "action": "type",
  "value": "{{company_name}}",
  "selectorB": "#org-name",
  "valueB": "",
  "presenterNote": "Start with the customer's legal entity name.",
  "typingDelayMs": 40
}
```

| Action | Behavior |
| ------ | -------- |
| `type` | Spotlight, clear the field, type `value` character by character, then dispatch `input`/`change` |
| `click` | Spotlight, then click |
| `select` | Spotlight, then select the option whose value or label matches `value` |
| `highlight_only` | Spotlight and callout only |
| `navigate` | Open the URL in `value` in every browser (app B uses `valueB` if set) |

The picker builds selectors in this priority order: `data-testid` (and similar test attributes), `id`, `name`, `aria-label`, `placeholder`, then a CSS path. A selector is only used if it matches exactly one element. Elements inside iframes can't be picked. Selectors can be any [Playwright selector](https://playwright.dev/python/docs/selectors) and can be edited by hand.

`selectorB` and `valueB` are optional and only used for app B in Compare mode.

A demo file has this shape: `{ "spotlitVersion": 1, "name", "targetUrl", "mode", "targetUrlB", "browsers": { "A": "chrome", "B": "msedge" }, "variables": { "key": "value" }, "steps": [...] }`. Only `steps` is required. `mode` is `cross`, `compare` or `single`.

## Configuration

Set these environment variables on the `backend` service:

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `BROWSERS` | `chrome,msedge` | Browsers used by API clients that send `launch` without a mode (the control panel always sends one). `chromium` also works if you add `chromium` to the `playwright install` line in `backend/Dockerfile` |
| `SCREEN_WIDTH` / `SCREEN_HEIGHT` | `1920` / `1080` | Virtual display size |
| `STEP_TIMEOUT_MS` | `10000` | How long to wait for a step's element to become visible |
| `SPOTLIGHT_LEAD_MS` | `700` | Pause between highlighting an element and acting on it |

Frontend build-time overrides: `VITE_NOVNC_URL` and `VITE_WS_URL`.

## Development

```bash
# Backend (requires a display; easiest inside the container)
cd backend && pip install -r requirements-dev.txt && pytest

# Frontend with hot reload, proxying to a backend on :8000
cd frontend && npm install && npm run dev
```

## Layout

```text
backend/
  app/main.py             FastAPI routes, WebSocket command handling, auto-play
  app/browser_manager.py  Chrome + Edge Playwright lifecycle, concurrent step execution
  app/dom_scripts.py      Injected element picker and spotlight scripts
  app/static/sample.html  Sample form for trying Spotlit
  app/static/sample-v2.html  "Modernized" version of the sample form, for Compare mode
frontend/src/
  App.tsx                 Layout and demo state
  components/             ControlHeader, VariablesBar, StepList, BrowserViewport
  hooks/useDemoSocket.ts  WebSocket connection with auto-reconnect
  lib/demo.ts             Step helpers, interpolation, JSON import/export
```
