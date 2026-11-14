"""Agent tool-call schemas (spec §7). Every call is validated before it reaches the client."""

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, field_validator

from app.agent.graph import normalize_graph_expr, valid_x_range
from app.logs import log_event

_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


class _Tool(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Speak(_Tool):
    tool: Literal["speak"]
    text: str = Field(min_length=1, max_length=600)

    @field_validator("text")
    @classmethod
    def at_most_two_sentences(cls, v: str) -> str:
        # Spoken replies are capped at 2 sentences; trim rather than drop the hint.
        return " ".join(_SENTENCE_END.split(v.strip())[:2])


class Highlight(_Tool):
    tool: Literal["highlight"]
    lineId: str


class MarkMistake(_Tool):
    tool: Literal["mark_mistake"]
    lineId: str
    note: str = Field(min_length=1, max_length=80)


class WriteHandwriting(_Tool):
    tool: Literal["write_handwriting"]
    afterLineId: str
    latex: str = Field(min_length=1, max_length=2000)


class DrawGraph(_Tool):
    tool: Literal["draw_graph"]
    expr: str = Field(min_length=1, max_length=500)
    nearLineId: str
    xRange: tuple[float, float] | None = None

    @field_validator("expr")
    @classmethod
    def plottable(cls, v: str) -> str:
        norm = normalize_graph_expr(v)
        if norm is None:
            raise ValueError("expression is not a plottable function of x")
        return norm

    @field_validator("xRange")
    @classmethod
    def sane_range(cls, v: tuple[float, float] | None) -> tuple[float, float] | None:
        if not valid_x_range(v):
            raise ValueError("xRange must be [lo, hi] with lo < hi")
        return v


ToolCall = Annotated[
    Speak | Highlight | MarkMistake | WriteHandwriting | DrawGraph, Field(discriminator="tool")
]
_ADAPTER: TypeAdapter[ToolCall] = TypeAdapter(ToolCall)

ALL_TOOLS = frozenset({"speak", "highlight", "mark_mistake", "write_handwriting", "draw_graph"})


def _line_refs(call: ToolCall) -> list[str]:
    match call:
        case Highlight() | MarkMistake():
            return [call.lineId]
        case WriteHandwriting():
            return [call.afterLineId]
        case DrawGraph():
            return [call.nearLineId]
        case _:
            return []


def validate_tool_call(
    raw: dict[str, Any], *, line_ids: set[str], allowed: frozenset[str] = ALL_TOOLS
) -> ToolCall | None:
    """Parse one raw call. Invalid, disallowed, or unknown-line calls are logged and dropped.

    O(1): line-id membership is a set lookup.
    """
    try:
        call = _ADAPTER.validate_python(raw)
    except ValidationError as e:
        log_event("tool_dropped", reason="invalid", raw=raw, errors=e.error_count())
        return None
    if call.tool not in allowed:
        log_event("tool_dropped", reason="not_allowed", tool=call.tool)
        return None
    missing = [i for i in _line_refs(call) if i not in line_ids]
    if missing:
        # Never guess a position: a call pointing at an unknown line is dropped.
        log_event("tool_dropped", reason="unknown_line", tool=call.tool, line_ids=missing)
        return None
    return call


def _params(model: type[_Tool]) -> dict[str, Any]:
    schema = model.model_json_schema()
    props = {k: v for k, v in schema["properties"].items() if k != "tool"}
    for p in props.values():
        p.pop("title", None)
    return {
        "type": "object",
        "properties": props,
        "required": [r for r in schema.get("required", []) if r != "tool"],
    }


_DESCRIPTIONS: dict[str, tuple[type[_Tool], str]] = {
    "speak": (Speak, "Say something out loud to the student. At most 2 short sentences, no LaTeX."),
    "highlight": (Highlight, "Highlight one OCR line on the page, by its id."),
    "mark_mistake": (
        MarkMistake,
        "Circle a line that contains a mistake, with a note of at most 80 characters.",
    ),
    "write_handwriting": (
        WriteHandwriting,
        "Write the next step in the student's handwriting directly below a line. LaTeX.",
    ),
    "draw_graph": (
        DrawGraph,
        "Plot y = expr (in x, e.g. 'x^2 - 3*x') next to a line. Optional x range.",
    ),
}


def tool_declarations(allowed: frozenset[str] = ALL_TOOLS) -> list[dict[str, Any]]:
    """Provider-neutral function declarations: name, description, JSON-schema parameters."""
    return [
        {"name": name, "description": desc, "parameters": _params(model)}
        for name, (model, desc) in _DESCRIPTIONS.items()
        if name in allowed
    ]
