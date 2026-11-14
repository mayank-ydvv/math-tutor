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
