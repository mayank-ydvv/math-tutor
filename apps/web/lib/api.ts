import { z } from "zod";
import { env } from "./env";
import { SseParser } from "./sse";
import { CheckResponse, parseAskEvent, type AskEvent } from "./tools/schema";

const Health = z.object({ ok: z.literal(true) });

/** GET /health. Resolves false on any network or shape error. O(1). */
export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/health`, { signal, cache: "no-store" });
    return res.ok && Health.safeParse(await res.json()).success;
  } catch {
    return false;
  }
}

export interface AskRequest {
  sessionId: string;
  pageId: string;
  transcript: string;
  recentTranscript: string[];
  /** WebP base64 of the current page, long edge ≤ 1600 px. */
  snapshot: string;
  lines: Array<{ id: string; latex: string }>;
  roastLevel?: number;
  examMode?: boolean;
}

/**
 * POST /ask and hand each validated event to `onEvent` the moment it arrives, so the
 * first hint is spoken before the model has finished the rest. O(response bytes).
 */
export async function ask(req: AskRequest, onEvent: (e: AskEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/ask`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`The tutor server answered ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (const payload of parser.push(value)) {
      let raw: unknown;
      try {
        raw = JSON.parse(payload);
      } catch {
        console.warn("dropped non-JSON /ask event", payload);
        continue;
      }
      const event = parseAskEvent(raw);
      if (event) onEvent(event);
    }
  }
}

export interface CheckRequest {
  pageId: string;
  /** WebP base64 of the changed region only. */
  region: string;
  /** The region in page coords. */
  bbox: [number, number, number, number];
  sessionId?: string;
  roastLevel?: number;
}

/** POST /check. Throws on HTTP errors or a response that doesn't match the contract. */
export async function check(req: CheckRequest, signal?: AbortSignal): Promise<CheckResponse> {
  const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok) throw new Error(`/check answered ${res.status}`);
  return CheckResponse.parse(await res.json());
}
