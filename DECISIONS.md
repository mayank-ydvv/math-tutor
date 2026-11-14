# Decisions

Choices the spec left open, and the reason for each. Newest at the bottom of each phase.

## Phase 0 — Scaffold

- **TypeScript 6.0, not 7.** `typescript-eslint` (used by `eslint-config-next`) supports `<6.1`. Revisit when it supports 7.
- **ESLint 9.** `eslint-config-next` 16 is tested on 9; 10 is not needed.
- **jsdom 30.** pnpm's release-age policy rejects packages published in the last day; jsdom 31 was too new. Don't bypass the policy.
- **The API is a pnpm workspace package** (`services/api/package.json` wraps `uv`) so one `pnpm dev` / `pnpm lint` / `pnpm test` runs both apps.
- **Python 3.11 via uv**, pinned in `services/api/.python-version`. mypy runs with `--strict` plus the pydantic plugin.
- **`fake` is an extra value for `STT_PROVIDER`, `LLM_PROVIDER` and `OCR_PROVIDER`.** CI sets it so no test can reach the network.
- **Provider factories raise `ProviderNotConfiguredError`** for providers not wired yet, instead of falling back silently to a fake.
- **`WEB_ORIGIN` env var** (default `http://localhost:3000`) is the only CORS origin the API allows.
- **One `.env` at the repo root.** The API reads it via pydantic-settings; `next.config.ts` copies it into `process.env` with `node:util.parseEnv` (no dependency). Values already set win.
- **Service worker registers in production builds only**, so `next dev` never serves stale cached pages.
- **Migration file name uses the Supabase CLI timestamp format** (`20261114000000_init.sql`).
- **Schema additions beyond the spec (additive only):** a length-4 check on `ocr_lines.bbox` (Postgres ignores `int[4]`), and indexes on `sessions(user_id, created_at)` and `pages(session_id)` for RLS lookups.
- **RLS on child tables uses a `security definer` function `owns_page(page_id)`.** That is one indexed lookup per row check instead of nested RLS on `pages` and `sessions`.
- **`httpx2` for FastAPI's TestClient.** Starlette deprecated plain `httpx` for the test client.
- **Product name in the UI: "Notebook Tutor".**

## Phase 1 — Canvas and pages

- **Three coordinate spaces.** *Page* (0–1000 per axis, what we store), *world* (tldraw's canvas; tldraw calls it "page space", so we say "world" to avoid the clash) and *screen*. Every notebook page is 1000 world units wide, so world x and page x line up.
- **Notebook pages are locked image shapes at the back of the tldraw document.** Each one carries `meta.notebookPage`. PDFs, photos and blank sheets all work this way, so region export always includes the background.
- **Pages stack vertically with a 48-unit gap.** `pageAt` uses binary search on y: O(log P).
- **Blank pages are a generated ruled sheet** (1000×1414, A4), not an empty rectangle. That way OCR and the vision model see the same paper as the student.
- **Importing into a fresh notebook replaces the untouched starter page.** If anything has been drawn, the import appends instead.
- **Tutor layer = tldraw's `OnTheCanvas` slot.** That slot sits inside the camera-transformed HTML layer, so pan and zoom cost one CSS transform (O(1)) instead of re-rendering marks. Mark outlines divide by `--tl-zoom` to keep a constant screen thickness. No per-mark viewport culling yet; the browser skips painting offscreen elements.
- **Palm rejection uses tldraw's pen mode.** We switch pen mode on for *any* `pen` pointer (tldraw itself only does so for direct-display pens). While it is on, tldraw ignores touch drawing, but two-finger pinch still zooms. We don't swallow touch events ourselves, because that would break pinch.
- **Stroke capture is left to tldraw.** It already uses coalesced pointer events and batches rendering per animation frame (spec §8.6).
- **Dirty bbox per stroke is read once, when the stroke completes** (`isComplete` false → true): O(points drawn). Erased strokes don't mark a region dirty yet; revisit in Phase 3.
- **Check padding is 16 page units** (≈16 world px at zoom 1), clamped to the page.
- **Region export** uses `editor.toImage` with explicit bounds, `padding: 0` and light mode. Its pixel ratio caps the long edge at 1600 px. The real size is read back from the encoded image.
- **The photo input has no `capture` attribute**, so phones offer both camera and library. Laptops get a separate Webcam button (`getUserMedia`).
- **pdf.js is imported on demand** and its worker is bundled via `new URL(..., import.meta.url)`. Rendering pauses while the tab is hidden (pdf.js waits on animation frames) and resumes when the tab is shown again.
- **Local persistence uses tldraw's `persistenceKey`** (IndexedDB, per session id) until Supabase sync lands in Phase 6.
- **`?debug=1`** outlines each pen-idle region and exposes `window.__tutor` for manual testing.
- **tldraw license:** the SDK runs without a key on localhost, but on a real HTTPS domain it stops rendering after 5 s without one. `NEXT_PUBLIC_TLDRAW_LICENSE_KEY` is read automatically. A hobby license is free (with watermark); a trial lasts 100 days.
