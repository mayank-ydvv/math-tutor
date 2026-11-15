"""Provider container, built once at startup and shared by all requests."""

import asyncio
from dataclasses import dataclass, field
from typing import Protocol

import httpx
from fastapi import Request

from app.cache import LineCache
from app.config import Settings
from app.math.verify import StepResult, check_step
from app.providers.llm import LLMClient, make_gate_llm, make_llm
from app.providers.ocr import MathOCR, make_ocr
from app.providers.stt import SpeechToText, make_stt
from app.ratelimit import RateLimiter


class StepChecking(Protocol):
    async def check(self, prev_latex: str, curr_latex: str) -> StepResult: ...

    def close(self) -> None: ...


class InlineChecker:
    """Runs checks in a thread without a timeout. Tests only: production uses StepChecker."""

    async def check(self, prev_latex: str, curr_latex: str) -> StepResult:
        return await asyncio.to_thread(check_step, prev_latex, curr_latex)

    def close(self) -> None:
        pass


@dataclass
class Providers:
    settings: Settings
    stt: SpeechToText
    llm: LLMClient
    ocr: MathOCR
    checker: StepChecking = field(default_factory=InlineChecker)
    lines: LineCache = field(default_factory=LineCache)
    gate_llm: LLMClient | None = None  # None: use `llm`
    ask_limit: RateLimiter = field(default_factory=lambda: RateLimiter(20, 60))
    check_limit: RateLimiter = field(default_factory=lambda: RateLimiter(60, 60))


def build_providers(settings: Settings, http: httpx.AsyncClient) -> Providers:
    from app.math.pool import StepChecker  # spawns worker processes

    checker: StepChecking = (
        StepChecker(size=settings.check_workers, timeout=settings.check_timeout_s)
        if settings.check_workers > 0
        else InlineChecker()
    )
    llm = make_llm(settings, http)
    return Providers(
        settings=settings,
        stt=make_stt(settings, http),
        llm=llm,
        gate_llm=make_gate_llm(settings, http, llm),
        ocr=make_ocr(settings, http),
        checker=checker,
        ask_limit=RateLimiter(settings.rate_ask_per_min, 60),
        check_limit=RateLimiter(settings.rate_check_per_min, 60),
    )


def get_providers(request: Request) -> Providers:
    providers: Providers = request.app.state.providers
    return providers
