"""POST /check: OCR a changed region, verify new steps, flag definite mistakes (spec §7, §8)."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.agent.notes import explain_mistake
from app.cache import CachedLine, PageLines
from app.deps import Providers, get_providers
from app.errors import MESSAGES, classify
from app.logs import log_event, timed
from app.providers import ProviderError, ProviderNotConfiguredError
from app.ratelimit import client_key, enforce
from app.routes.ask import MAX_SNAPSHOT_B64, decode_snapshot

router = APIRouter()

# A line further than this below its predecessor starts a new problem (page units).
MAX_STEP_GAP = 120


class CheckRequest(BaseModel):
    pageId: str = Field(min_length=1, max_length=64)
    region: str = Field(min_length=1, max_length=MAX_SNAPSHOT_B64)
    bbox: tuple[int, int, int, int]
    sessionId: str | None = Field(default=None, max_length=64)
    roastLevel: int = Field(default=0, ge=0, le=3)

    @field_validator("bbox")
    @classmethod
    def in_page(cls, v: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
        x0, y0, x1, y1 = v
        if not (0 <= x0 < x1 <= 1000 and 0 <= y0 < y1 <= 1000):
            raise ValueError("bbox must be [x0, y0, x1, y1] inside 0-1000 with x0<x1, y0<y1")
        return v


class LineOut(BaseModel):
    id: str
    latex: str
    bbox: tuple[int, int, int, int]


class MistakeOut(BaseModel):
    lineId: str
    note: str
    roast: str | None = None  # only with roast mode on, for silly slips


class CheckResponse(BaseModel):
    lines: list[LineOut]
    mistakes: list[MistakeOut]
    removed: list[str] = Field(default_factory=list)  # ids erased or rewritten in the region
    cleared: list[str] = Field(default_factory=list)  # previously flagged, now fine


def _predecessor(page: PageLines, line: CachedLine) -> CachedLine | None:
    prev = page.neighbour(line, -1)
    if prev is None or line.bbox[1] - prev.bbox[3] > MAX_STEP_GAP:
        return None
    return prev


@router.post("/check", response_model_exclude_none=True)
async def check(
    req: CheckRequest, request: Request, providers: Annotated[Providers, Depends(get_providers)]
) -> CheckResponse:
    enforce(providers.check_limit, client_key(request, providers.settings.trust_proxy))
    image = decode_snapshot(req.region)
    if image is None:
        raise HTTPException(422, "region is empty")
    try:
        with timed("check_ocr", page=req.pageId) as extra:
            ocr = await providers.ocr.read_lines(image, req.bbox)
            extra["lines"] = len(ocr)
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("check_failed", error=str(e))
        raise HTTPException(503, MESSAGES[classify(e)]) from e

    cache = providers.lines
    update = cache.apply_region(req.pageId, req.bbox, ocr)
    page = cache.page(req.pageId)

    # Re-check only what changed: new lines, plus the line after each change (its
    # predecessor is different now). O(k) checks, each bounded by the worker timeout.
    todo: dict[str, CachedLine] = {ln.id: ln for ln in update.changed}
    for ln in update.changed:
        nxt = page.neighbour(ln, 1)
        if nxt is not None:
            todo.setdefault(nxt.id, nxt)
    if update.removed:
        for ln in update.lines:
            todo.setdefault(ln.id, ln)  # a line above may have vanished

    pairs = [(ln, _predecessor(page, ln)) for ln in todo.values()]
    with timed("check_verify", page=req.pageId, steps=len(pairs)):
        results = await asyncio.gather(
            *(providers.checker.check(prev.latex, ln.latex) for ln, prev in pairs if prev)
        )

    flagged: list[tuple[CachedLine, CachedLine]] = []
    cleared: list[str] = []
    it = iter(results)
    for ln, prev in pairs:
        was_flagged = ln.verdict == "mistake"
        if prev is None:
            ln.verdict, ln.note = "unknown", None
        else:
            res = next(it)
            ln.parsed_ok, ln.verdict = res.curr_parsed, res.verdict
            if res.verdict == "mistake":
                flagged.append((ln, prev))
                continue
            ln.note = None
        if was_flagged:
            cleared.append(ln.id)

    model = providers.settings.agent_model_name()  # notes: the fast model the agent uses
    with timed("check_notes", mistakes=len(flagged)):
        notes = await asyncio.gather(
            *(
                explain_mistake(providers.llm, model, prev.latex, ln.latex, req.roastLevel)
                for ln, prev in flagged
            )
        )
    mistakes: list[MistakeOut] = []
    for (ln, _), result in zip(flagged, notes, strict=True):
        ln.note = result.note
        mistakes.append(MistakeOut(lineId=ln.id, note=result.note, roast=result.roast))

    return CheckResponse(
        lines=[LineOut(id=ln.id, latex=ln.latex, bbox=ln.bbox) for ln in update.lines],
        mistakes=mistakes,
        removed=update.removed,
        cleared=cleared,
    )
