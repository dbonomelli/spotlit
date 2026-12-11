import asyncio
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from pydantic import ValidationError

from .browser_manager import BROWSER_CATALOG, BrowserManager, parse_launch
from .models import Step, resolve_step

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("spotlit")

STATIC_DIR = Path(__file__).parent / "static"


class ConnectionManager:
    def __init__(self) -> None:
        self.active: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)

    async def broadcast(self, message: dict[str, Any]) -> None:
        data = json.dumps(message)
        for ws in list(self.active):
            try:
                await ws.send_text(data)
            except Exception:  # noqa: BLE001 - drop dead sockets
                self.disconnect(ws)


class DemoController:
    """Translates WebSocket commands into browser actions and broadcasts results."""

    def __init__(self, connections: ConnectionManager):
        self.connections = connections
        self.browsers = BrowserManager(connections.broadcast)
        self.autoplay_task: asyncio.Task | None = None
        self.running_index: int | None = None

    def status(self) -> dict[str, Any]:
        return {
            "type": "status",
            **self.browsers.status(),
            "running": self.running_index is not None,
            "runningIndex": self.running_index,
            "autoplay": bool(self.autoplay_task and not self.autoplay_task.done()),
        }

    async def send_status(self) -> None:
        await self.connections.broadcast(self.status())

    async def log(self, message: str, level: str = "info") -> None:
        await self.connections.broadcast({"type": "log", "level": level, "message": message})

    async def report(self, action: str, results: list[dict[str, Any]]) -> bool:
        ok = all(r["ok"] for r in results) and bool(results)
        for r in results:
            if not r["ok"]:
                await self.log(f"{action} failed in {r['browser']}: {r.get('error')}", "error")
        return ok

    async def handle(self, msg: dict[str, Any]) -> None:
        kind = msg.get("type")
        if kind == "stop":
            await self.stop_autoplay()
            return
        if kind == "get_status":
            await self.send_status()
            return
        if kind in {"run_step", "autoplay"} and self.autoplay_task and not self.autoplay_task.done():
            await self.log("Auto-play is running. Stop it first.", "warning")
            return
        if kind == "autoplay":
            self.autoplay_task = asyncio.create_task(self.autoplay(msg))
            await self.send_status()
            return

        async with self.browsers.lock:
            if kind == "launch":
                try:
                    mode, targets = parse_launch(msg, self.browsers.channels)
                except ValueError as exc:
                    await self.log(str(exc), "error")
                    await self.send_status()
                    return
                await self.log(f"Launching {', '.join(BROWSER_CATALOG[t.channel] for t in targets)} ({mode})…")
                results = await self.browsers.launch(mode, targets)
                if await self.report("Launch", results):
                    await self.log("Browsers ready.", "success")
            elif kind == "close":
                await self.browsers.close()
                await self.log("Browsers closed.")
            elif not self.browsers.launched:
                await self.log("Launch the browsers first.", "warning")
            elif kind == "navigate":
                urls = msg.get("urls") or {}
                fallback = (msg.get("url") or "").strip()
                await self.report(
                    "Navigate",
                    await self.browsers.navigate({str(k): str(v).strip() for k, v in urls.items()} or {"A": fallback}),
                )
            elif kind == "pick_mode":
                enabled = bool(msg.get("enabled"))
                await self.report("Pick mode", await self.browsers.set_pick_mode(enabled))
            elif kind == "clear_highlights":
                await self.report("Clear highlights", await self.browsers.clear_highlights())
            elif kind == "run_step":
                await self.run_step(msg.get("step") or {}, int(msg.get("index", 0)), msg.get("variables") or {})
            else:
                await self.log(f"Unknown command: {kind}", "error")
        await self.send_status()

    async def run_step(self, raw_step: dict[str, Any], index: int, variables: dict[str, str]) -> bool:
        step_id = raw_step.get("id")
        try:
            step = resolve_step(Step.model_validate(raw_step), {str(k): str(v) for k, v in variables.items()})
        except ValidationError as exc:
            await self.connections.broadcast(
                {
                    "type": "step_result",
                    "index": index,
                    "stepId": step_id,
                    "ok": False,
                    "results": [],
                    "error": f"Invalid step: {exc.errors()[0]['msg']}",
                }
            )
            return False
        if self.browsers.pick_mode:
            await self.browsers.set_pick_mode(False)
        self.running_index = index
        await self.connections.broadcast({"type": "step_started", "index": index, "stepId": step_id})
        await self.send_status()
        try:
            results = await self.browsers.run_step(step, index + 1)
        finally:
            self.running_index = None
        ok = await self.report(f"Step {index + 1}", results)
        await self.connections.broadcast({"type": "step_result", "index": index, "stepId": step_id, "ok": ok, "results": results})
        return ok

    async def autoplay(self, msg: dict[str, Any]) -> None:
        steps = msg.get("steps") or []
        variables = msg.get("variables") or {}
        start = max(0, int(msg.get("startIndex", 0)))
        delay = max(0, int(msg.get("delayMs", 1500))) / 1000
        completed = True
        try:
            if not self.browsers.launched:
                await self.log("Launch the browsers first.", "warning")
                completed = False
                return
            for index in range(start, len(steps)):
                async with self.browsers.lock:
                    ok = await self.run_step(steps[index], index, variables)
                if not ok:
                    completed = False
                    await self.log(f"Auto-play stopped at step {index + 1}.", "warning")
                    break
                if index < len(steps) - 1:
                    await asyncio.sleep(delay)
        except asyncio.CancelledError:
            completed = False
            raise
        finally:
            await self.connections.broadcast({"type": "autoplay_finished", "completed": completed})
            self.autoplay_task = None
            await self.send_status()

    async def stop_autoplay(self) -> None:
        task = self.autoplay_task
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            await self.log("Auto-play stopped.")
        await self.send_status()


connections = ConnectionManager()
controller = DemoController(connections)


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await controller.stop_autoplay()
    await controller.browsers.shutdown()


app = FastAPI(title="Spotlit", lifespan=lifespan)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, **controller.browsers.status()}


@app.get("/sample")
async def sample_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "sample.html")


@app.get("/sample-v2")
async def sample_v2_page() -> FileResponse:
    return FileResponse(STATIC_DIR / "sample-v2.html")


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket) -> None:
    await connections.connect(ws)
    await ws.send_text(json.dumps(controller.status()))
    tasks: set[asyncio.Task] = set()
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await controller.log("Invalid JSON message.", "error")
                continue
            # Run each command as a task so "stop" can interrupt long-running work.
            task = asyncio.create_task(_safe_handle(msg))
            tasks.add(task)
            task.add_done_callback(tasks.discard)
    except WebSocketDisconnect:
        pass
    finally:
        connections.disconnect(ws)


async def _safe_handle(msg: dict[str, Any]) -> None:
    try:
        await controller.handle(msg)
    except Exception as exc:  # noqa: BLE001 - surfaced to the UI
        log.exception("Command failed: %s", msg.get("type"))
        await controller.log(f"{msg.get('type')} failed: {exc}", "error")
        await controller.send_status()
