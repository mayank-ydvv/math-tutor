"""Groq chat completions (OpenAI-compatible) as a fast JSON classifier for the intent gate.

Measured from India (Nov 2026): openai/gpt-oss-20b answers the gate in ~440 ms vs ~800 ms
for Gemini Flash-Lite, 8/8 correct on a probe. Only `complete_json` is used.
"""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers import ProviderError, ProviderNotConfiguredError

JSON = dict[str, Any]
GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
MAX_RETRY_WAIT_S = 2.0


class GroqLLM:
    def __init__(self, http: httpx.AsyncClient, api_key: str) -> None:
        self.http = http
        self.api_key = api_key

    async def complete_json(
        self, *, system: str, user: str, model: str, schema: JSON, image_webp: bytes | None = None
    ) -> JSON:
        if not self.api_key:
            raise ProviderNotConfiguredError("GROQ_API_KEY is not set")
        body: JSON = {
            "model": model,
            "temperature": 0,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        if model.startswith("openai/gpt-oss"):
            body["reasoning_effort"] = "low"  # a yes/no decision doesn't need long reasoning
        res = await self._post(body)
        if res.status_code >= 400:
            raise ProviderError(f"Groq HTTP {res.status_code}: {res.text[:300]}")
        try:
            out = json.loads(res.json()["choices"][0]["message"]["content"])
        except (KeyError, IndexError, json.JSONDecodeError) as e:
            raise ProviderError("Groq returned something that isn't JSON") from e
        if not isinstance(out, dict):
            raise ProviderError("Groq returned JSON that is not an object")
        return out

    async def _post(self, body: JSON) -> httpx.Response:
        """POST; on a 429 with a short Retry-After, wait and retry once (bursts, not abuse)."""
        headers = {"Authorization": f"Bearer {self.api_key}"}
        res = await self.http.post(GROQ_CHAT_URL, headers=headers, json=body)
        if res.status_code == 429:
            try:
                wait = float(res.headers.get("retry-after", "1"))
            except ValueError:
                wait = 1.0
            if wait <= MAX_RETRY_WAIT_S:
                await asyncio.sleep(wait)
                res = await self.http.post(GROQ_CHAT_URL, headers=headers, json=body)
        return res

    def stream_tool_calls(
        self, *, system: str, user: str, model: str, image_webp: bytes | None, tools: list[JSON]
    ) -> AsyncIterator[JSON]:
        raise ProviderNotConfiguredError("Groq is only used for the intent gate")
