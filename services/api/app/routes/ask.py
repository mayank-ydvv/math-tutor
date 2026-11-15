"""POST /ask → text/event-stream of tool calls (spec §7)."""

import base64
import binascii
import json
from collections.abc import AsyncIterator
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agent.orchestrator import run_agent
from app.agent.prompt import PromptLine
from app.deps import Providers, get_providers
from app.errors import friendly
from app.logs import log_event, timed
from app.providers import ProviderError, ProviderNotConfiguredError
from app.ratelimit import client_key, enforce

router = APIRouter()

MAX_SNAPSHOT_B64 = 4_000_000  # a 1600 px WebP is far smaller; this only stops abuse


class LineIn(BaseModel):
    id: str = Field(min_length=1, max_length=16)
    latex: str = Field(max_length=2000)
    bbox: tuple[int, int, int, int] | None = None


class AskRequest(BaseModel):
    sessionId: str = Field(min_length=1, max_length=64)
    pageId: str = Field(min_length=1, max_length=64)
    transcript: str = Field(min_length=1, max_length=2000)
    recentTranscript: list[str] = Field(default_factory=list, max_length=5)
    snapshot: str = Field(default="", max_length=MAX_SNAPSHOT_B64)
    lines: list[LineIn] = Field(default_factory=list, max_length=400)
    # Until sessions live in Supabase (Phase 6) the client sends these settings.
    roastLevel: int = Field(default=0, ge=0, le=3)
    examMode: bool = False


def decode_snapshot(snapshot: str) -> bytes | None:
    if not snapshot:
        return None
    data = snapshot.split(",", 1)[1] if snapshot.startswith("data:") else snapshot
    try:
        return base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(422, "snapshot is not valid base64") from e


def sse(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, separators=(',', ':'))}\n\n"


async def ask_events(
    req: AskRequest, providers: Providers, snapshot: bytes | None
) -> AsyncIterator[str]:
    try:
        lines = [PromptLine(ln.id, ln.latex) for ln in req.lines]
        if not lines:
            # The client has no lines for this page (new page, or another device did the
            # checking). Use the server's line cache, so ids match /check; OCR the page
            # snapshot only if nothing is cached yet.
            cached = providers.lines.known_lines(req.pageId)
            if not cached and snapshot:
                with timed("ask_ocr", page=req.pageId) as extra:
                    ocr = await providers.ocr.read_lines(snapshot, (0, 0, 1000, 1000))
                    extra["lines"] = len(ocr)
                cached = providers.lines.apply_region(req.pageId, (0, 0, 1000, 1000), ocr).lines
            if cached:
                lines = [PromptLine(ln.id, ln.latex) for ln in cached]
                found = [{"id": ln.id, "latex": ln.latex, "bbox": list(ln.bbox)} for ln in cached]
                yield sse({"type": "lines", "lines": found})

        with timed("ask_agent", page=req.pageId):
            async for call in run_agent(
                providers.llm,
                model=providers.settings.agent_model_name(),
                transcript=req.transcript,
                recent=req.recentTranscript,
                lines=lines,
                snapshot_webp=snapshot,
                roast_level=req.roastLevel,
                exam_mode=req.examMode,
            ):
                yield sse(call.model_dump(exclude_none=True))
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("ask_failed", error=str(e))
        yield sse(friendly(e))
    yield sse({"type": "done"})


@router.post("/ask")
async def ask(
    req: AskRequest, request: Request, providers: Annotated[Providers, Depends(get_providers)]
) -> StreamingResponse:
    enforce(providers.ask_limit, client_key(request, providers.settings.trust_proxy))
    snapshot = decode_snapshot(req.snapshot)
    return StreamingResponse(
        ask_events(req, providers, snapshot),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
