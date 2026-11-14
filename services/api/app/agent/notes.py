"""Short notes (and optional roasts) for flagged steps.

SymPy decides *whether* a step is wrong; the LLM only explains *why*, in ≤ 80 characters
(spec §8.4), and, when roast mode is on, adds a tease about a *silly* slip.
"""

from dataclasses import dataclass
from typing import Any

from app.agent.safety import safe_roast
from app.logs import log_event
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.llm import LLMClient

MAX_NOTE = 80
MAX_ROAST = 160
FALLBACK_NOTE = "This step doesn't follow from the line above."

NOTE_SYSTEM = """\
You are a math tutor marking a student's notebook. A computer algebra system has confirmed
that the CURRENT line does not follow from the PREVIOUS line.
- note: one short note (max 80 characters) naming the likely slip, e.g. "sign flipped when
  moving the 3" or "dropped the 2x term". Do not give the correct answer. No LaTeX.
- silly: true only for a careless slip the student certainly knows how to avoid (sign error,
  dropped term, arithmetic like 3+4=8). False for conceptual or genuinely hard steps.
{roast_rule}"""

ROAST_RULES = {
    0: "- roast: always the empty string.",
    1: "- roast: if silly, one light, friendly tease (max 1 sentence); else empty.",
    2: "- roast: if silly, one sarcastic line (max 1 sentence); else empty.",
    3: "- roast: if silly, a full comedic roast of the MISTAKE (max 2 sentences); else empty.",
}
ROAST_LIMITS = (
    "\n  Roasts target the mistake, never the person. No slurs, no insults about identity,"
    " body, or intelligence. Say math in words, no LaTeX."
)

NOTE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "note": {"type": "string"},
        "silly": {"type": "boolean"},
        "roast": {"type": "string"},
    },
    "required": ["note", "silly", "roast"],
}


@dataclass(frozen=True)
class MistakeNote:
    note: str
    roast: str | None = None


def clamp(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def note_system_prompt(roast_level: int) -> str:
    level = min(3, max(0, roast_level))
    rule = ROAST_RULES[level] + (ROAST_LIMITS if level > 0 else "")
    return NOTE_SYSTEM.format(roast_rule=rule)


async def explain_mistake(
    llm: LLMClient, model: str, prev_latex: str, curr_latex: str, roast_level: int = 0
) -> MistakeNote:
    try:
        out = await llm.complete_json(
            system=note_system_prompt(roast_level),
            user=f"PREVIOUS: {prev_latex}\nCURRENT: {curr_latex}",
            model=model,
            schema=NOTE_SCHEMA,
        )
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("note_failed", error=str(e))
        return MistakeNote(FALLBACK_NOTE)
    note = str(out.get("note", "")).strip()
    roast = None
    # Roast only when enabled AND the model judged the slip silly; then the blocklist.
    if roast_level > 0 and out.get("silly") is True:
        roast = safe_roast(clamp(str(out.get("roast", "")), MAX_ROAST))
        if roast is None and out.get("roast"):
            log_event("roast_blocked")
    return MistakeNote(clamp(note, MAX_NOTE) if note else FALLBACK_NOTE, roast)
