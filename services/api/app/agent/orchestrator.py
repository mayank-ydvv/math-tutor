"""Runs one tutor turn: prompt → streamed tool calls → validated calls, in order."""

import time
from collections.abc import AsyncIterator, Sequence

from app.agent.prompt import PromptLine, build_system_prompt, build_user_message
from app.agent.safety import safe_speech
from app.agent.tools import (
    ALL_TOOLS,
    MarkMistake,
    Speak,
    ToolCall,
    tool_declarations,
    validate_tool_call,
)
from app.logs import log_event
from app.providers.llm import LLMClient

EXAM_BLOCKED = frozenset({"write_handwriting"})


async def run_agent(
    llm: LLMClient,
    *,
    model: str,
    transcript: str,
    recent: Sequence[str],
    lines: Sequence[PromptLine],
    snapshot_webp: bytes | None,
    roast_level: int = 0,
    exam_mode: bool = False,
) -> AsyncIterator[ToolCall]:
    """Yield each valid tool call as soon as the model finishes it.

    O(L) to build the prompt plus O(1) per tool call (set lookups for line ids).
    """
    allowed = ALL_TOOLS - EXAM_BLOCKED if exam_mode else ALL_TOOLS
    line_ids = {ln.id for ln in lines}
    start = time.perf_counter()
    first = True
    async for raw in llm.stream_tool_calls(
        system=build_system_prompt(roast_level, exam_mode),
        user=build_user_message(transcript, recent, lines),
        model=model,
        image_webp=snapshot_webp,
        tools=tool_declarations(allowed),
    ):
        call = validate_tool_call(raw, line_ids=line_ids, allowed=allowed)
        if call is None:
            continue
        # Blocklist backstop on everything the student will hear or read.
        if isinstance(call, Speak):
            call = call.model_copy(update={"text": safe_speech(call.text)})
        elif isinstance(call, MarkMistake):
            call = call.model_copy(update={"note": safe_speech(call.note)[:80]})
        if first:
            first = False
            ms = round((time.perf_counter() - start) * 1000, 1)
            log_event("stage", stage="agent_first_tool", ms=ms, tool=call.tool)
        yield call
