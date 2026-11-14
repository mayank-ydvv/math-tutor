"""Short notes for flagged steps. SymPy decides *whether* a step is wrong; the LLM only
explains *why*, in ≤ 80 characters (spec §8.4)."""

from typing import Any

from app.logs import log_event
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.llm import LLMClient

MAX_NOTE = 80
FALLBACK_NOTE = "This step doesn't follow from the line above."

NOTE_SYSTEM = (
    "You are a math tutor marking a student's notebook. A computer algebra system has "
    "confirmed that the CURRENT line does not follow from the PREVIOUS line. Write one "
    "short note (max 80 characters) naming the likely slip, e.g. 'sign flipped when "
    "moving the 3' or 'dropped the 2x term'. Do not give the correct answer. No LaTeX."
)
NOTE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"note": {"type": "string"}},
    "required": ["note"],
}


def clamp_note(note: str) -> str:
    note = " ".join(note.split())
    return note if len(note) <= MAX_NOTE else note[: MAX_NOTE - 1].rstrip() + "…"


async def explain_mistake(llm: LLMClient, model: str, prev_latex: str, curr_latex: str) -> str:
    try:
        out = await llm.complete_json(
            system=NOTE_SYSTEM,
            user=f"PREVIOUS: {prev_latex}\nCURRENT: {curr_latex}",
            model=model,
            schema=NOTE_SCHEMA,
        )
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("note_failed", error=str(e))
        return FALLBACK_NOTE
    note = str(out.get("note", "")).strip()
    return clamp_note(note) if note else FALLBACK_NOTE
