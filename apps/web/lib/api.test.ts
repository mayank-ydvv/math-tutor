import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_MESSAGE, ask, check, httpMessage } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("httpMessage", () => {
  it("explains rate limits and outages in plain words", () => {
    expect(httpMessage(429)).toMatch(/few seconds/);
    expect(httpMessage(503)).toMatch(/isn't answering/);
    expect(httpMessage(500)).toMatch(/problem/);
  });
});

describe("network failures", () => {
  it("turns a failed fetch into the offline message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(check({ pageId: "p", region: "x", bbox: [0, 0, 1, 1] })).rejects.toThrow(OFFLINE_MESSAGE);
  });

  it("keeps aborts as aborts", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));
    await expect(
      ask({ sessionId: "s", pageId: "p", transcript: "t", recentTranscript: [], snapshot: "", lines: [] }, () => {}),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps HTTP errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
    await expect(check({ pageId: "p", region: "x", bbox: [0, 0, 1, 1] })).rejects.toThrow(/few seconds/);
  });
});
