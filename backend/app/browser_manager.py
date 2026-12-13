import asyncio
import logging
import os
import shutil
import tempfile
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from playwright.async_api import BrowserContext, Page, Playwright, async_playwright

from . import dom_scripts
from .models import LaunchTarget, Step

log = logging.getLogger("spotlit.browsers")

Broadcast = Callable[[dict[str, Any]], Awaitable[None]]

BROWSER_CATALOG = {
    "chrome": "Google Chrome",
    "msedge": "Microsoft Edge",
    "chromium": "Chromium",
}

LAUNCH_MODES = ("cross", "compare", "single")


def parse_launch(msg: dict[str, Any], default_channels: list[str]) -> tuple[str, list[LaunchTarget]]:
    """Build launch targets from a ``launch`` command.

    cross: one URL in every default browser. compare: side A and side B, each with its own
    browser and URL. single: one browser, full width.
    """
    mode = msg.get("mode") or "cross"
    if mode not in LAUNCH_MODES:
        raise ValueError(f"Unknown launch mode: {mode}")
    if msg.get("targets"):
        targets = [LaunchTarget.model_validate(t) for t in msg["targets"]]
    else:
        url = (msg.get("url") or "").strip()
        targets = [LaunchTarget(side=chr(65 + i), channel=c, url=url) for i, c in enumerate(default_channels)]
    expected = {"single": 1, "compare": 2}.get(mode)
    if len(targets) > len(BROWSER_CATALOG):
        raise ValueError(f"At most {len(BROWSER_CATALOG)} browsers can be launched")
    if not targets or (expected and len(targets) != expected) or len({t.side for t in targets}) != len(targets):
        raise ValueError(f"{mode} mode needs {expected or 'at least one'} browser target(s)")
    for t in targets:
        if t.channel not in BROWSER_CATALOG:
            raise ValueError(f"Unsupported browser: {t.channel}")
        t.url = t.url.strip()
    if mode == "compare" and not all(t.url for t in targets):
        raise ValueError("Compare mode needs a URL for both app A and app B")
    return mode, sorted(targets, key=lambda t: t.side)


@dataclass
class BrowserSession:
    channel: str
    side: str
    label: str
    context: BrowserContext
    user_data_dir: str

    @property
    def page(self) -> Page | None:
        open_pages = [p for p in self.context.pages if not p.is_closed()]
        return open_pages[-1] if open_pages else None


class BrowserManager:
    """Owns the Chrome + Edge Playwright contexts and runs actions on both at once."""

    def __init__(self, broadcast: Broadcast):
        self._broadcast = broadcast
        self._pw: Playwright | None = None
        self.sessions: list[BrowserSession] = []
        self.pick_mode = False
        self.mode: str = "cross"
        self.lock = asyncio.Lock()
        self.screen_width = int(os.getenv("SCREEN_WIDTH", "1920"))
        self.screen_height = int(os.getenv("SCREEN_HEIGHT", "1080"))
        self.channels = [c.strip() for c in os.getenv("BROWSERS", "chrome,msedge").split(",") if c.strip()]
        self.step_timeout_ms = int(os.getenv("STEP_TIMEOUT_MS", "10000"))
        self.spotlight_lead_ms = int(os.getenv("SPOTLIGHT_LEAD_MS", "700"))

    @property
    def launched(self) -> bool:
        return bool(self.sessions)

    def status(self) -> dict[str, Any]:
        return {
            "launched": self.launched,
            "pickMode": self.pick_mode,
            "mode": self.mode,
            "browsers": [
                {"channel": s.channel, "side": s.side, "label": s.label, "url": s.page.url if s.page else None}
                for s in self.sessions
            ],
        }

    async def _ensure_playwright(self) -> Playwright:
        if self._pw is None:
            self._pw = await async_playwright().start()
        return self._pw

    async def launch(self, mode: str, targets: list[LaunchTarget]) -> list[dict[str, Any]]:
        await self.close()
        self.mode = mode
        pw = await self._ensure_playwright()
        width = self.screen_width // len(targets)
        labels = [_session_label(mode, t) for t in targets]
        results = await asyncio.gather(
            *[self._launch_one(pw, t, label, i * width, width) for i, (t, label) in enumerate(zip(targets, labels))],
            return_exceptions=True,
        )
        report = []
        for target, label, result in zip(targets, labels, results):
            if isinstance(result, BaseException):
                log.exception("Failed to launch %s", target.channel, exc_info=result)
                report.append({"browser": label, "ok": False, "error": _short_error(result)})
            else:
                self.sessions.append(result)
                report.append({"browser": label, "ok": True})
        urls = {t.side: t.url for t in targets if t.url}
        if self.sessions and urls:
            report_nav = await self.navigate(urls)
            for item in report:
                nav = next((n for n in report_nav if n["browser"] == item["browser"]), None)
                if nav and not nav["ok"]:
                    item.update(ok=False, error=nav["error"])
        return report

    async def _launch_one(self, pw: Playwright, target: LaunchTarget, label: str, x: int, width: int) -> BrowserSession:
        channel = target.channel
        user_data_dir = tempfile.mkdtemp(prefix=f"spotlit-{channel}-")
        try:
            context = await pw.chromium.launch_persistent_context(
                user_data_dir,
                channel=None if channel == "chromium" else channel,
                headless=False,
                no_viewport=True,
                ignore_default_args=["--enable-automation"],
                args=[
                    f"--window-position={x},0",
                    f"--window-size={width},{self.screen_height}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-features=Translate,msEdgeSidebarV2,msHubApps,msImplicitSignin",
                    "--disable-infobars",
                    "--disable-dev-shm-usage",
                    "--disable-gpu",
                    "--disable-gpu-sandbox",
                    "--disable-software-rasterizer",
                    "--hide-crash-restore-bubble",
                ],
            )
        except BaseException:
            shutil.rmtree(user_data_dir, ignore_errors=True)
            raise
        session = BrowserSession(
            channel=channel,
            side=target.side,
            label=label,
            context=context,
            user_data_dir=user_data_dir,
        )
        await context.expose_binding(dom_scripts.PICKER_BINDING, self._on_element_picked)
        context.on("page", self._watch_page)
        for page in context.pages:
            self._watch_page(page)
        if not context.pages:
            await context.new_page()
        await self._place_window(context, x, width)
        return session

    async def _place_window(self, context: BrowserContext, x: int, width: int) -> None:
        # The window manager ignores --window-position, so set the bounds through CDP.
        try:
            cdp = await context.new_cdp_session(context.pages[0])
            window = await cdp.send("Browser.getWindowForTarget")
            bounds = {"left": x, "top": 0, "width": width, "height": self.screen_height}
            await cdp.send("Browser.setWindowBounds", {"windowId": window["windowId"], "bounds": bounds})
            await cdp.detach()
        except Exception as exc:  # noqa: BLE001 - placement is cosmetic
            log.warning("Could not place window at x=%s: %s", x, exc)

    def _watch_page(self, page: Page) -> None:
        async def on_load(_: Any = None) -> None:
            if self.pick_mode:
                await _safe_evaluate(page, dom_scripts.PICKER_ENABLE_JS, dom_scripts.PICKER_BINDING)

        page.on("domcontentloaded", lambda _: asyncio.ensure_future(on_load()))

    async def _on_element_picked(self, source: dict[str, Any], payload: dict[str, Any]) -> None:
        if not self.pick_mode:
            return
        page = source.get("page")
        session = next((s for s in self.sessions if page in s.context.pages), None)
        await self._broadcast(
            {
                "type": "element_picked",
                "browser": session.label if session else "unknown",
                "side": session.side if session else None,
                "selector": payload.get("selector", ""),
                "meta": payload.get("meta", {}),
            }
        )

    async def close(self) -> None:
        self.pick_mode = False
        sessions, self.sessions = self.sessions, []
        for s in sessions:
            try:
                await s.context.close()
            except Exception:  # noqa: BLE001 - browser may already be gone
                pass
            shutil.rmtree(s.user_data_dir, ignore_errors=True)

    async def shutdown(self) -> None:
        await self.close()
        if self._pw is not None:
            await self._pw.stop()
            self._pw = None

    async def _for_each(self, fn: Callable[[BrowserSession, Page], Awaitable[Any]]) -> list[dict[str, Any]]:
        async def run(session: BrowserSession) -> dict[str, Any]:
            page = session.page
            if page is None:
                return {"browser": session.label, "ok": False, "error": "No open tab"}
            try:
                await fn(session, page)
                return {"browser": session.label, "ok": True}
            except Exception as exc:  # noqa: BLE001 - reported to the UI
                log.warning("%s failed: %s", session.label, exc)
                return {"browser": session.label, "ok": False, "error": _short_error(exc)}

        return list(await asyncio.gather(*[run(s) for s in self.sessions]))

    async def navigate(self, urls: dict[str, str]) -> list[dict[str, Any]]:
        """Open ``urls[side]`` in each browser; sides without their own URL use side A's."""

        async def go(session: BrowserSession, page: Page) -> None:
            url = urls.get(session.side) or urls.get("A") or ""
            if not url:
                raise ValueError("No URL")
            await page.goto(_with_scheme(url), wait_until="domcontentloaded", timeout=30000)
            await page.bring_to_front()

        return await self._for_each(go)

    async def set_pick_mode(self, enabled: bool) -> list[dict[str, Any]]:
        self.pick_mode = enabled

        # Main frame only: playback resolves selectors against the top document.
        async def apply(_: BrowserSession, page: Page) -> None:
            if enabled:
                await _safe_evaluate(page, dom_scripts.PICKER_ENABLE_JS, dom_scripts.PICKER_BINDING)
            else:
                await _safe_evaluate(page, dom_scripts.PICKER_DISABLE_JS)

        return await self._for_each(apply)

    async def clear_highlights(self) -> list[dict[str, Any]]:
        async def clear(_: BrowserSession, page: Page) -> None:
            await _safe_evaluate(page, dom_scripts.CLEAR_SPOTLIGHT_JS)

        return await self._for_each(clear)

    async def run_step(self, step: Step, step_number: int) -> list[dict[str, Any]]:
        """Run an already-interpolated step on every browser concurrently."""

        async def run(session: BrowserSession, page: Page) -> None:
            # In compare mode, app B may have its own selector/value; blank falls back to A's.
            side_b = self.mode == "compare" and session.side == "B"
            selector = step.selectorB if side_b and step.selectorB is not None else step.selector
            value = step.valueB if side_b and step.valueB is not None else step.value
            if step.action == "navigate":
                await _safe_evaluate(page, dom_scripts.CLEAR_SPOTLIGHT_JS)
                await page.goto(_with_scheme(value or selector), wait_until="domcontentloaded", timeout=30000)
                return

            if not selector:
                raise ValueError("Step has no selector")
            locator = page.locator(selector).first
            await locator.wait_for(state="visible", timeout=self.step_timeout_ms)
            await locator.evaluate(
                dom_scripts.SPOTLIGHT_JS,
                {"stepNumber": step_number, "label": step.label, "note": step.presenterNote},
            )
            await asyncio.sleep(self.spotlight_lead_ms / 1000)

            if step.action == "type":
                await locator.fill("", timeout=self.step_timeout_ms)
                await locator.focus(timeout=self.step_timeout_ms)
                # Type one character per call so cancelling (Stop) halts typing immediately.
                for char in value:
                    await page.keyboard.type(char)
                    await asyncio.sleep(step.typingDelayMs / 1000)
                await locator.evaluate(dom_scripts.DISPATCH_INPUT_EVENTS_JS)
            elif step.action == "click":
                await locator.click(timeout=self.step_timeout_ms)
            elif step.action == "select":
                await locator.select_option(value, timeout=self.step_timeout_ms)

        return await self._for_each(run)


async def _safe_evaluate(target: Any, script: str, arg: Any = None) -> Any:
    try:
        return await target.evaluate(script, arg)
    except Exception as exc:  # noqa: BLE001 - pages may be navigating
        log.debug("evaluate skipped: %s", exc)
        return None


def _with_scheme(url: str) -> str:
    return url if "://" in url else f"https://{url}"


def _session_label(mode: str, target: LaunchTarget) -> str:
    name = BROWSER_CATALOG.get(target.channel, target.channel)
    return f"App {target.side} · {name}" if mode == "compare" else name


def _short_error(exc: BaseException) -> str:
    text = str(exc).strip() or exc.__class__.__name__
    return text.splitlines()[0][:300]
