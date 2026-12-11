import asyncio
import logging
import os
import shutil
import tempfile
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from playwright.async_api import BrowserContext, Page, Playwright, async_playwright

from . import dom_scripts
from .models import Step

log = logging.getLogger("spotlit.browsers")

Broadcast = Callable[[dict[str, Any]], Awaitable[None]]

BROWSER_CATALOG = {
    "chrome": "Google Chrome",
    "msedge": "Microsoft Edge",
    "chromium": "Chromium",
}


@dataclass
class BrowserSession:
    channel: str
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
            "browsers": [
                {"channel": s.channel, "label": s.label, "url": s.page.url if s.page else None}
                for s in self.sessions
            ],
        }

    async def _ensure_playwright(self) -> Playwright:
        if self._pw is None:
            self._pw = await async_playwright().start()
        return self._pw

    async def launch(self, url: str) -> list[dict[str, Any]]:
        await self.close()
        pw = await self._ensure_playwright()
        count = max(1, len(self.channels))
        width = self.screen_width // count
        results = await asyncio.gather(
            *[self._launch_one(pw, channel, i * width, width) for i, channel in enumerate(self.channels)],
            return_exceptions=True,
        )
        report = []
        for channel, result in zip(self.channels, results):
            label = BROWSER_CATALOG.get(channel, channel)
            if isinstance(result, BaseException):
                log.exception("Failed to launch %s", channel, exc_info=result)
                report.append({"browser": label, "ok": False, "error": _short_error(result)})
            else:
                self.sessions.append(result)
                report.append({"browser": label, "ok": True})
        if self.sessions and url:
            report_nav = await self.navigate(url)
            for item in report:
                nav = next((n for n in report_nav if n["browser"] == item["browser"]), None)
                if nav and not nav["ok"]:
                    item.update(ok=False, error=nav["error"])
        return report

    async def _launch_one(self, pw: Playwright, channel: str, x: int, width: int) -> BrowserSession:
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
                    "--hide-crash-restore-bubble",
                ],
            )
        except BaseException:
            shutil.rmtree(user_data_dir, ignore_errors=True)
            raise
        session = BrowserSession(
            channel=channel,
            label=BROWSER_CATALOG.get(channel, channel),
            context=context,
            user_data_dir=user_data_dir,
        )
        await context.expose_binding(dom_scripts.PICKER_BINDING, self._on_element_picked)
        context.on("page", self._watch_page)
        for page in context.pages:
            self._watch_page(page)
        if not context.pages:
            await context.new_page()
        return session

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

    async def navigate(self, url: str) -> list[dict[str, Any]]:
        if "://" not in url:
            url = f"https://{url}"

        async def go(_: BrowserSession, page: Page) -> None:
            await page.goto(url, wait_until="domcontentloaded", timeout=30000)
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

        async def run(_: BrowserSession, page: Page) -> None:
            if step.action == "navigate":
                await _safe_evaluate(page, dom_scripts.CLEAR_SPOTLIGHT_JS)
                target = step.value or step.selector
                if "://" not in target:
                    target = f"https://{target}"
                await page.goto(target, wait_until="domcontentloaded", timeout=30000)
                return

            if not step.selector:
                raise ValueError("Step has no selector")
            locator = page.locator(step.selector).first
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
                for char in step.value:
                    await page.keyboard.type(char)
                    await asyncio.sleep(step.typingDelayMs / 1000)
                await locator.evaluate(dom_scripts.DISPATCH_INPUT_EVENTS_JS)
            elif step.action == "click":
                await locator.click(timeout=self.step_timeout_ms)
            elif step.action == "select":
                await locator.select_option(step.value, timeout=self.step_timeout_ms)
                await locator.evaluate(dom_scripts.DISPATCH_INPUT_EVENTS_JS)

        return await self._for_each(run)


async def _safe_evaluate(target: Any, script: str, arg: Any = None) -> Any:
    try:
        return await target.evaluate(script, arg)
    except Exception as exc:  # noqa: BLE001 - pages may be navigating
        log.debug("evaluate skipped: %s", exc)
        return None


def _short_error(exc: BaseException) -> str:
    text = str(exc).strip() or exc.__class__.__name__
    return text.splitlines()[0][:300]
