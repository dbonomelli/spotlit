import re
from typing import Literal

from pydantic import BaseModel, Field

StepAction = Literal["type", "click", "select", "highlight_only", "navigate"]

_VAR_PATTERN = re.compile(r"\{\{\s*([\w.-]+)\s*\}\}")


class Step(BaseModel):
    id: str
    order: int = 0
    label: str = ""
    selector: str = ""
    selectorB: str | None = None
    action: StepAction = "highlight_only"
    value: str = ""
    valueB: str | None = None
    presenterNote: str = ""
    typingDelayMs: int = Field(default=40, ge=0, le=2000)


class LaunchTarget(BaseModel):
    side: str = Field(pattern=r"^[A-Z]$")
    channel: str
    url: str = ""


def interpolate(text: str, variables: dict[str, str]) -> str:
    """Replace ``{{name}}`` placeholders; unknown variables are left untouched."""
    return _VAR_PATTERN.sub(lambda m: str(variables.get(m.group(1), m.group(0))), text or "")


def resolve_step(step: Step, variables: dict[str, str]) -> Step:
    return step.model_copy(
        update={
            "label": interpolate(step.label, variables),
            "value": interpolate(step.value, variables),
            "presenterNote": interpolate(step.presenterNote, variables),
            "selector": interpolate(step.selector, variables),
            # Blank means "same as app A"; keep that distinct from an override that resolves to "".
            "valueB": interpolate(step.valueB, variables) if step.valueB else None,
            "selectorB": interpolate(step.selectorB, variables) if step.selectorB else None,
        }
    )
