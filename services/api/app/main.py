"""FastAPI entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.deps import build_providers
from app.logs import configure_logging, log_event
from app.routes import ask, audio, check, sessions


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    settings = get_settings()
    # One pooled client for every provider call: connections are reused (latency budget §11).
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(30.0, connect=5.0),
        limits=httpx.Limits(max_connections=50, max_keepalive_connections=20),
    ) as http:
        providers = build_providers(settings, http)
        app.state.providers = providers
        log_event(
            "startup",
            stt=settings.stt_provider,
            llm=settings.llm_provider,
            ocr=settings.ocr_provider,
            agent_model=settings.agent_model_name(),
        )
        try:
            yield
        finally:
            app.state.providers.checker.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="AI Math Tutor API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.web_origins(),
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/health")
    async def health() -> dict[str, bool]:
        return {"ok": True}

    app.include_router(ask.router)
    app.include_router(audio.router)
    app.include_router(check.router)
    app.include_router(sessions.router)
    return app


app = create_app()
