"""DELETE /sessions/{id} (spec §12): forget what the API holds for a session.

The database rows (session → pages → strokes, annotations, OCR lines) are deleted by the
signed-in client through Supabase, where RLS proves ownership and the delete cascades.
The API never stores audio, and holds only the OCR text of pages in memory; this purges
it. Page ids are random UUIDs, and dropping a cache entry only costs a re-read.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.deps import Providers, get_providers
from app.logs import log_event

router = APIRouter()


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(
    session_id: str,
    providers: Annotated[Providers, Depends(get_providers)],
    page_ids: Annotated[list[str], Query(alias="pageId", max_length=200)] = [],  # noqa: B006
) -> Response:
    dropped = sum(providers.lines.drop_page(pid) for pid in page_ids)
    log_event(
        "session_deleted", session=session_id, pages=len(page_ids), cached_pages_dropped=dropped
    )
    return Response(status_code=204)
