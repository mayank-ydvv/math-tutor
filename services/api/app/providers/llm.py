"""LLM client. Default: Gemini (free tier). Alt: Claude. Selected by LLM_PROVIDER."""

import json
from collections.abc import AsyncIterator
from typing import Any, Protocol

import httpx

from app.config import Settings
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


class GeminiLLM:
    def __init__(self, client: GeminiClient) -> None:
        self.client = client

    async def complete_json(
        self, *, system: str, user: str, model: str, schema: JSON, image_webp: bytes | None = None
    ) -> JSON:
        body: JSON = {
            "model": model,
            "system_instruction": system,
            "input": user_input(user, image_webp),
            "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
            "generation_config": {"thinking_level": "minimal"},
        }
        asm = StepAssembler()
        async for event in self.client.events(body):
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
        body: JSON = {
            "model": model,
            "system_instruction": system,
            "input": user_input(user, image_webp),
            "tools": [{"type": "function", **t} for t in tools],
            # "any": the model must answer through tools, never as free text.
            "generation_config": {"tool_choice": "any", "thinking_level": "minimal"},
        }
        asm = StepAssembler()
        emitted = False
        async for event in self.client.events(body):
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
            return GeminiLLM(GeminiClient(http, settings.gemini_api_key))
        case _:
            raise ProviderNotConfiguredError(
                f"LLM provider '{settings.llm_provider}' is not wired yet"
            )
