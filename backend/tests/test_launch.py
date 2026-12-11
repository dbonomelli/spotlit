import pytest

from app.browser_manager import parse_launch
from app.models import Step, resolve_step

DEFAULTS = ["chrome", "msedge"]


def test_legacy_launch_is_cross_browser_on_one_url():
    mode, targets = parse_launch({"url": " http://x "}, DEFAULTS)
    assert mode == "cross"
    assert [(t.side, t.channel, t.url) for t in targets] == [("A", "chrome", "http://x"), ("B", "msedge", "http://x")]


def test_compare_mode_keeps_separate_urls_and_browsers():
    msg = {
        "mode": "compare",
        "targets": [
            {"side": "B", "channel": "chrome", "url": "http://new"},
            {"side": "A", "channel": "chrome", "url": "http://old"},
        ],
    }
    _, targets = parse_launch(msg, DEFAULTS)
    assert [(t.side, t.url) for t in targets] == [("A", "http://old"), ("B", "http://new")]


def test_single_mode_takes_one_browser():
    mode, targets = parse_launch({"mode": "single", "targets": [{"side": "A", "channel": "msedge", "url": "u"}]}, DEFAULTS)
    assert mode == "single" and [t.channel for t in targets] == ["msedge"]


@pytest.mark.parametrize(
    "msg",
    [
        {"mode": "bogus", "url": "u"},
        {"mode": "single", "url": "u"},
        {"mode": "compare", "targets": [{"side": "A", "channel": "chrome", "url": "u"}, {"side": "B", "channel": "chrome"}]},
        {"mode": "single", "targets": [{"side": "A", "channel": "firefox", "url": "u"}]},
        {"mode": "compare", "targets": [{"side": "A", "channel": "chrome", "url": "u"}] * 2},
        {"targets": [{"side": chr(65 + i), "channel": "chrome", "url": "u"} for i in range(4)]},
    ],
)
def test_invalid_launch_is_rejected(msg):
    with pytest.raises(ValueError):
        parse_launch(msg, DEFAULTS)


def test_side_b_fields_are_interpolated():
    step = Step(id="1", action="type", selectorB="#{{f}}", valueB="{{name}} 2.0")
    resolved = resolve_step(step, {"f": "org-name", "name": "Acme"})
    assert resolved.selectorB == "#org-name" and resolved.valueB == "Acme 2.0"


def test_side_b_override_resolving_to_empty_stays_an_override():
    resolved = resolve_step(Step(id="1", value="a", valueB="{{empty}}"), {"empty": ""})
    assert resolved.valueB == ""
    assert resolve_step(Step(id="1", value="a", valueB=""), {}).valueB is None
