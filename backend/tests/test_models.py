from app.models import Step, interpolate, resolve_step


def test_interpolate_replaces_known_and_keeps_unknown():
    assert interpolate("Hi {{ company_name }} / {{missing}}", {"company_name": "Acme"}) == "Hi Acme / {{missing}}"


def test_resolve_step_interpolates_text_fields():
    step = Step(id="1", label="Type {{co}}", action="type", value="{{co}} Inc", presenterNote="For {{co}}", selector="#x")
    resolved = resolve_step(step, {"co": "Acme"})
    assert (resolved.label, resolved.value, resolved.presenterNote) == ("Type Acme", "Acme Inc", "For Acme")
    assert step.value == "{{co}} Inc"


def test_step_defaults():
    step = Step.model_validate({"id": "a"})
    assert step.action == "highlight_only"
    assert step.typingDelayMs == 40
