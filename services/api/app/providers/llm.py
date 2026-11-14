"""LLM client. Default: Gemini Flash (free tier). Alt: Claude. Selected by LLM_PROVIDER."""

from collections.abc import AsyncIterator
from typing import Any, Protocol

from app.config import Settings
from app.providers import ProviderNotConfiguredError

JSON = dict[str, Any]


class LLMClient(Protocol):
    async def complete_json(self, system: str, user: str, *, model: str) -> JSON:
        """One-shot call at temperature 0 that must return a JSON object (intent gate, notes)."""
        ...

    def stream_tool_calls(
        self,
        system: str,
        user: str,
        *,
        model: str,
        image_webp: bytes | None,
        tools: list[JSON],
    ) -> AsyncIterator[JSON]:
        """Stream the agent's tool calls one by one as they are produced."""
        ...


class FakeLLM:
    """Scripted LLM for tests: returns canned JSON and a canned tool-call list."""

    def __init__(
        self, json_reply: JSON | None = None, tool_calls: list[JSON] | None = None
    ) -> None:
        self.json_reply: JSON = json_reply if json_reply is not None else {"ask": False}
        self.tool_calls: list[JSON] = tool_calls if tool_calls is not None else []

    async def complete_json(self, system: str, user: str, *, model: str) -> JSON:
        return self.json_reply

    async def stream_tool_calls(
        self,
        system: str,
        user: str,
        *,
        model: str,
        image_webp: bytes | None,
        tools: list[JSON],
    ) -> AsyncIterator[JSON]:
        for call in self.tool_calls:
            yield call


def make_llm(settings: Settings) -> LLMClient:
    if settings.llm_provider == "fake":
        return FakeLLM()
    raise ProviderNotConfiguredError(f"LLM provider '{settings.llm_provider}' is not wired yet")
