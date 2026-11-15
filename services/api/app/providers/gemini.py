"""Gemini via the Interactions API (Google's recommended API for new work, GA June 2026).

Docs: https://aistudio.google.com/api-reference/interactions-api
Requests are stateless (`store: false`) and streamed over SSE so tool calls reach the
client as soon as each one is complete.
"""

import base64
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers import ProviderError, ProviderNotConfiguredError

JSON = dict[str, Any]
INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"


class _ThinkingLevelRejected(ProviderError):
    """400 from Gemini: the model doesn't support the requested thinking level."""


def user_input(text: str, image_webp: bytes | None) -> list[JSON]:
    content: list[JSON] = [{"type": "text", "text": text}]
    if image_webp:
        content.append(
            {
                "type": "image",
                "mime_type": "image/webp",
                "data": base64.b64encode(image_webp).decode("ascii"),
            }
        )
    return [{"type": "user_input", "content": content}]


# Lite models accept "minimal" thinking; others (e.g. gemini-3.8-flash) start at "low".
THINKING_FALLBACK = "low"


class GeminiClient:
    def __init__(self, http: httpx.AsyncClient, api_key: str) -> None:
        self.http = http
        self.api_key = api_key
        # model → thinking level it accepted after rejecting the requested one
        self._thinking: dict[str, str] = {}

    async def events(self, body: JSON) -> AsyncIterator[JSON]:
        """POST an interaction with stream=true and yield each SSE event payload.

        If the model rejects the requested thinking level, retry once with a level it
        supports and remember it for that model (no hard-coded per-model table).
        """
        model = str(body.get("model", ""))
        gen = dict(body.get("generation_config") or {})
        if "thinking_level" in gen and model in self._thinking:
            gen["thinking_level"] = self._thinking[model]
            body = {**body, "generation_config": gen}
        try:
            async for event in self._events(body):
                yield event
        except _ThinkingLevelRejected:
            if gen.get("thinking_level") == THINKING_FALLBACK:
                raise ProviderError(
                    f"{model} rejected thinking level {THINKING_FALLBACK}"
                ) from None
            self._thinking[model] = THINKING_FALLBACK
            retry = {**body, "generation_config": {**gen, "thinking_level": THINKING_FALLBACK}}
            async for event in self._events(retry):
                yield event

    async def _events(self, body: JSON) -> AsyncIterator[JSON]:
        if not self.api_key:
            raise ProviderNotConfiguredError("GEMINI_API_KEY is not set")
        async with self.http.stream(
            "POST",
            INTERACTIONS_URL,
            params={"alt": "sse"},
            headers={"x-goog-api-key": self.api_key},
            json={**body, "store": False, "stream": True},
        ) as res:
            if res.status_code >= 400:
                detail = (await res.aread()).decode("utf-8", "replace")[:500]
                if res.status_code == 400 and "thinking level" in detail.lower():
                    raise _ThinkingLevelRejected(detail)
                raise ProviderError(f"Gemini HTTP {res.status_code}: {detail}")
            async for line in res.aiter_lines():
                if not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if not payload or payload == "[DONE]":
                    continue
                event: JSON = json.loads(payload)
                if event.get("event_type") == "error":
                    raise ProviderError(f"Gemini stream error: {event.get('error')}")
                yield event


class StepAssembler:
    """Turns step.start / step.delta / step.stop events into tool calls and text.

    O(1) per event; argument fragments are joined once per call on step.stop.
    """

    def __init__(self) -> None:
        self._calls: dict[int, tuple[str, JSON | None, list[str]]] = {}
        self.text: list[str] = []

    def feed(self, event: JSON) -> JSON | None:
        kind = event.get("event_type")
        idx = int(event.get("index", 0))
        if kind == "step.start":
            step = event.get("step") or {}
            if step.get("type") == "function_call":
                args = step.get("arguments")
                self._calls[idx] = (str(step.get("name", "")), args or None, [])
        elif kind == "step.delta":
            delta = event.get("delta") or {}
            if delta.get("type") == "arguments_delta" and idx in self._calls:
                self._calls[idx][2].append(str(delta.get("arguments", "")))
            elif delta.get("type") == "text":
                self.text.append(str(delta.get("text", "")))
        elif kind == "step.stop" and idx in self._calls:
            name, args, parts = self._calls.pop(idx)
            if args is None:
                try:
                    args = json.loads("".join(parts) or "{}")
                except json.JSONDecodeError as e:
                    raise ProviderError(f"bad function arguments for {name}") from e
            return {"tool": name, **(args or {})}
        return None
