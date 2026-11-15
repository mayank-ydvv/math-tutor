"""Intent gate (spec §8.1): is the student talking to the tutor right now?

Cheap rules run first (O(n) regex): the "stop" command, the "hey tutor" wake word and
empty filler. Everything else goes to the small model with the last few sentences as
context. The gate is conservative: unsure, garbled or failed → don't answer.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.logs import log_event
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.llm import LLMClient

WAKE_WORD = re.compile(r"\b(?:hey|hi|hello|ok|okay|yo)[\s,]+tutor\b", re.IGNORECASE)
_STOP = re.compile(
    r"^\W*(?:(?:hey|ok|okay)[\s,]+tutor[\s,]*)?"
    r"(?:stop(?:\s+(?:talking|it|please))?|please stop|be quiet|quiet|shush|shh+|"
    r"shut up|cancel|never\s?mind|that'?s enough|okay stop|ok stop)\W*$",
    re.IGNORECASE,
)
_FILLER = re.compile(
    r"^\W*(?:u+m+|u+h+|h+m+|ah+|oh+|okay|ok|yeah|yes|no|right|so|hmm+)\W*$", re.IGNORECASE
)

GATE_SYSTEM = """\
You decide whether a student, working on math homework with an AI tutor listening in the
background, is talking TO THE TUTOR right now and wants help. Answer with JSON {"ask": true}
or {"ask": false}.

ask = true only when the latest sentence is a question or request the tutor should answer:
asking how/why/what about the math, asking to check, explain, graph, finish or hint.
ask = false for: thinking aloud, frustration, reading the problem out loud, talking to
someone else in the room or on the phone, singing, counting, small talk, unclear fragments.
Reading a problem or worksheet aloud sounds like a command ("find ...", "solve ...",
"evaluate ...", "prove that ...") but is NOT a request to the tutor: answer false unless the
student also addresses the tutor ("can you ...", "help me ...", "how do I ...", "tutor, ...").
A question about the student's own work or next step ("is this right?", "does this look
ok?", "what now?") IS meant for the tutor, even without saying "tutor".
When unsure, answer false.

Examples:
"ugh I hate this" -> {"ask": false}
"mom I'll be down in 5" -> {"ask": false}
"wait why is this negative" -> {"ask": true}
"hey tutor graph this" -> {"ask": true}
"okay so two x plus three equals seven" -> {"ask": false}
"how do I start the first problem" -> {"ask": true}
"can you check my last line" -> {"ask": true}
"what's for dinner" -> {"ask": false}
"evaluate the integral of x squared from zero to two" -> {"ask": false}
"can you help me evaluate this integral" -> {"ask": true}
"""
GATE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"ask": {"type": "boolean"}},
    "required": ["ask"],
}


@dataclass(frozen=True)
class GateDecision:
    ask: bool
    command: Literal["stop"] | None = None
    reason: str = ""


def rule_decision(text: str, require_wake_word: bool = False) -> GateDecision | None:
    """The deterministic part. None means: ask the model. O(len(text))."""
    t = text.strip()
    if not t:
        return GateDecision(False, reason="empty")
    if _STOP.match(t):
        return GateDecision(False, "stop", "stop command")
    if WAKE_WORD.search(t):
        return GateDecision(True, reason="wake word")
    if _FILLER.match(t) or len(t.split()) < 2:
        return GateDecision(False, reason="filler")
    if require_wake_word:
        return GateDecision(False, reason="no wake word")
    return None


def gate_user_message(text: str, recent: Sequence[str]) -> str:
    earlier = [s.strip() for s in recent if s.strip()][-3:]
    lines = [f'Latest sentence: "{text.strip()}"']
    if earlier:
        lines.append("Said just before (oldest first): " + " / ".join(f'"{s}"' for s in earlier))
    return "\n".join(lines)


async def classify(
    llm: LLMClient,
    model: str,
    text: str,
    recent: Sequence[str] = (),
    require_wake_word: bool = False,
) -> GateDecision:
    ruled = rule_decision(text, require_wake_word)
    if ruled is not None:
        return ruled
    try:
        out = await llm.complete_json(
            system=GATE_SYSTEM,
            user=gate_user_message(text, recent),
            model=model,
            schema=GATE_SCHEMA,
        )
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("gate_failed", error=str(e))
        return GateDecision(False, reason="model error")
    # Conservative: only an explicit boolean true counts.
    return GateDecision(out.get("ask") is True, reason="model")
