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
  const res = await post("/ask", req, signal);
  if (!res.ok || !res.body) throw new Error(httpMessage(res.status));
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
  const res = await post("/check", req, signal);
  if (!res.ok) throw new Error(httpMessage(res.status));
  return CheckResponse.parse(await res.json());
}

export const OFFLINE_MESSAGE = "Can't reach the tutor server. Check your connection and try again.";

/** Words a student can act on, for each way a request can fail. */
export function httpMessage(status: number): string {
  if (status === 429) return "You're asking very fast. Give it a few seconds.";
  if (status === 503) return "The tutor's AI service isn't answering right now. Try again in a moment.";
  if (status >= 500) return "The tutor server hit a problem. Try again in a moment.";
  return `The tutor couldn't handle that request (${status}).`;
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  try {
    return await fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error(OFFLINE_MESSAGE); // network down, server stopped, CORS refused
  }
}
