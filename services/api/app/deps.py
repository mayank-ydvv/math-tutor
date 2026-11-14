"""Provider container, built once at startup and shared by all requests."""

from dataclasses import dataclass

import httpx
from fastapi import Request

from app.config import Settings
from app.providers.llm import LLMClient, make_llm
from app.providers.ocr import MathOCR, make_ocr
from app.providers.stt import SpeechToText, make_stt


@dataclass
class Providers:
    settings: Settings
    stt: SpeechToText
    llm: LLMClient
    ocr: MathOCR


def build_providers(settings: Settings, http: httpx.AsyncClient) -> Providers:
    return Providers(
        settings=settings,
        stt=make_stt(settings, http),
        llm=make_llm(settings, http),
        ocr=make_ocr(settings, http),
    )


def get_providers(request: Request) -> Providers:
    providers: Providers = request.app.state.providers
    return providers
