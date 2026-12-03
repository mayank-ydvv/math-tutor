"""LLM client. Default: Gemini (free tier). Alt: Claude. Selected by LLM_PROVIDER."""

import asyncio
import contextlib
import json
import re
from collections.abc import AsyncIterator, Callable
from typing import Any, Protocol

import httpx

from app.config import Settings
from app.logs import log_event
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.gemini import GeminiClient, StepAssembler, user_input

JSON = dict[str, Any]


class LLMClient(Protocol):
    async def complete_json(
        self, *, system: str, user: str, model: str, schema: JSON, image_webp: bytes | None = None
    ) -> JSON:
        """One call that must return a JSON object matching `schema` (gate, OCR, notes)."""
        ...

    def stream_tool_calls(
        self,
        *,
        system: str,
        user: str,
        model: str,
        image_webp: bytes | None,
        tools: list[JSON],
    ) -> AsyncIterator[JSON]:
        """Stream the agent's tool calls as `{"tool": name, **args}`, one at a time."""
        ...


# Free-tier models get overloaded ("high demand" 503s, or a stream that never starts).
# Before anything has streamed, one retry on a fallback model is safe: no duplicate output.
FIRST_EVENT_TIMEOUT_S = 6.0
# Once output has started, each further piece must arrive within this. A stream can stay
# open with no output (bookkeeping events only), which no HTTP read timeout catches.
STALL_TIMEOUT_S = 10.0
_RETRYABLE = re.compile(r"HTTP (429|500|502|503|504)\b")


class _NoFirstEvent(ProviderError):
    pass


def is_output(event: JSON) -> bool:
    """A tool call or text starting or growing; not bookkeeping (created, status, thought)."""
    kind = event.get("event_type")
    if kind == "step.start":
        return (event.get("step") or {}).get("type") != "thought"
    if kind == "step.delta":
        return (event.get("delta") or {}).get("type") in ("arguments_delta", "text")
    return False


async def _with_deadline(
    events: AsyncIterator[JSON], first_s: float, stall_s: float = STALL_TIMEOUT_S
) -> AsyncIterator[JSON]:
    """Pass events through. Fail if no output arrives within `first_s`, or if output stops
    for `stall_s`. Bookkeeping events pass through but never reset the clock. O(1) per event.
    """
    it = events.__aiter__()
    loop = asyncio.get_running_loop()
    deadline = loop.time() + first_s
    started = False
    try:
        while True:
            try:
                event = await asyncio.wait_for(it.__anext__(), max(deadline - loop.time(), 0))
            except StopAsyncIteration:
                return
            except (TimeoutError, httpx.TimeoutException) as e:
                if not started:
                    raise _NoFirstEvent(f"no response within {first_s:.0f} s") from e
                raise ProviderError(f"model stalled for {stall_s:.0f} s mid-answer") from e
            if is_output(event):
                started = True
                deadline = loop.time() + stall_s
            yield event
    finally:
        aclose = getattr(it, "aclose", None)
        if aclose is not None:
            with contextlib.suppress(Exception):
                await aclose()  # close the HTTP stream now, not at garbage collection


class GeminiLLM:
    def __init__(
        self,
        client: GeminiClient,
        fallbacks: dict[str, str] | None = None,
        first_event_timeout_s: float = FIRST_EVENT_TIMEOUT_S,
        stall_timeout_s: float = STALL_TIMEOUT_S,
    ) -> None:
        self.client = client
        self.fallbacks = fallbacks or {}
        self.first_event_timeout_s = first_event_timeout_s
        self.stall_timeout_s = stall_timeout_s

    async def _events(self, model: str, make_body: Callable[[str], JSON]) -> AsyncIterator[JSON]:
        """Stream a request; on overload/timeout before the first event, retry once on the
        model's fallback (if it has one)."""
        started = False
        try:
            async for event in _with_deadline(
                self.client.events(make_body(model)),
                self.first_event_timeout_s,
                self.stall_timeout_s,
            ):
                started = started or is_output(event)  # bookkeeping alone is safe to retry
                yield event
            return
        except ProviderError as e:
            fallback = self.fallbacks.get(model)
            retryable = isinstance(e, _NoFirstEvent) or bool(_RETRYABLE.search(str(e)))
            if started or not fallback or not retryable:
                raise
            log_event("model_fallback", model=model, fallback=fallback, reason=str(e)[:120])
        async for event in _with_deadline(
            self.client.events(make_body(fallback)),
            self.first_event_timeout_s,
            self.stall_timeout_s,
        ):
            yield event

    async def complete_json(
        self, *, system: str, user: str, model: str, schema: JSON, image_webp: bytes | None = None
    ) -> JSON:
        def body(m: str) -> JSON:
            return {
                "model": m,
                "system_instruction": system,
                "input": user_input(user, image_webp),
                "response_format": {
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema,
                },
                "generation_config": {"thinking_level": "minimal"},
            }

        asm = StepAssembler()
        async for event in self._events(model, body):
            asm.feed(event)
        text = "".join(asm.text).strip()
        try:
            out = json.loads(text)
        except json.JSONDecodeError as e:
            raise ProviderError(f"model did not return JSON: {text[:200]!r}") from e
        if not isinstance(out, dict):
            raise ProviderError("model returned JSON that is not an object")
        return out

    async def stream_tool_calls(
        self,
        *,
        system: str,
        user: str,
        model: str,
        image_webp: bytes | None,
        tools: list[JSON],
    ) -> AsyncIterator[JSON]:
        def body(m: str) -> JSON:
            return {
                "model": m,
                "system_instruction": system,
                "input": user_input(user, image_webp),
                "tools": [{"type": "function", **t} for t in tools],
                # "any": the model must answer through tools, never as free text.
                "generation_config": {"tool_choice": "any", "thinking_level": "minimal"},
            }

        asm = StepAssembler()
        emitted = False
        async for event in self._events(model, body):
            call = asm.feed(event)
            if call is not None:
                emitted = True
                yield call
        text = "".join(asm.text).strip()
        if not emitted and text:
            yield {"tool": "speak", "text": text}  # fallback if the model ignored tool_choice


class FakeLLM:
    """Scripted LLM for tests: canned JSON and a canned tool-call list."""

    def __init__(
        self, json_reply: JSON | None = None, tool_calls: list[JSON] | None = None
    ) -> None:
        self.json_reply: JSON = json_reply if json_reply is not None else {"ask": False}
        self.tool_calls: list[JSON] = tool_calls if tool_calls is not None else []
        self.last_user: str = ""
        self.last_system: str = ""

    async def complete_json(
        self, *, system: str, user: str, model: str, schema: JSON, image_webp: bytes | None = None
    ) -> JSON:
        self.last_user, self.last_system = user, system
        return self.json_reply

    async def stream_tool_calls(
        self,
        *,
        system: str,
        user: str,
        model: str,
        image_webp: bytes | None,
        tools: list[JSON],
    ) -> AsyncIterator[JSON]:
        self.last_user, self.last_system = user, system
        for call in self.tool_calls:
            yield call


def demo_llm() -> FakeLLM:
    """LLM_PROVIDER=fake: an offline stand-in that behaves like a tutor (dev, demos, latency
    plumbing). Tests build their own FakeLLM with explicit replies."""
    return FakeLLM(
        json_reply={
            "ask": True,
            "note": "check the sign on this line",
            "silly": False,
            "roast": "",
        },
        tool_calls=[
            {"tool": "highlight", "lineId": "L1"},
            {"tool": "speak", "text": "Start by recalling what the first problem is asking for."},
        ],
    )


def make_llm(settings: Settings, http: httpx.AsyncClient) -> LLMClient:
    match settings.llm_provider:
        case "fake":
            return demo_llm()
        case "gemini":
            fallbacks = {}
            if settings.agent_fallback_model:
                fallbacks[settings.agent_model_name()] = settings.agent_fallback_model
            if settings.ocr_fallback_model:
                fallbacks.setdefault(settings.ocr_model_name(), settings.ocr_fallback_model)
            return GeminiLLM(GeminiClient(http, settings.gemini_api_key), fallbacks)
        case _:
            raise ProviderNotConfiguredError(
                f"LLM provider '{settings.llm_provider}' is not wired yet"
            )


def make_gate_llm(settings: Settings, http: httpx.AsyncClient, main: LLMClient) -> LLMClient:
    """The gate's classifier: Groq when configured (fastest), else the main LLM."""
    if settings.llm_provider != "fake" and settings.gate_uses_groq():
        from app.providers.groq_llm import GroqLLM

        return GroqLLM(http, settings.groq_api_key)
    return main
