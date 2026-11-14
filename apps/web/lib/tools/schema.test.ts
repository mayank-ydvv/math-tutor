import { describe, expect, it, vi } from "vitest";
import { AudioMessage, parseAskEvent } from "./schema";

describe("parseAskEvent", () => {
  it("accepts every tool from the contract", () => {
    const calls = [
      { tool: "speak", text: "Hi." },
      { tool: "highlight", lineId: "L1" },
      { tool: "mark_mistake", lineId: "L3", note: "sign flipped" },
      { tool: "write_handwriting", afterLineId: "L2", latex: "x = 2" },
      { tool: "draw_graph", expr: "x^2", nearLineId: "L1", xRange: [-2, 2] },
      { tool: "draw_graph", expr: "x^2", nearLineId: "L1" },
    ];
    for (const c of calls) expect(parseAskEvent(c)).toEqual({ kind: "tool", call: c });
  });

  it("accepts control events", () => {
    expect(parseAskEvent({ type: "done" })).toEqual({ kind: "control", event: { type: "done" } });
    const lines = { type: "lines", lines: [{ id: "L1", latex: "x", bbox: [1, 2, 3, 4] }] };
    expect(parseAskEvent(lines)?.kind).toBe("control");
  });

  it("drops invalid calls", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseAskEvent({ tool: "speak" })).toBeNull();
    expect(parseAskEvent({ tool: "mark_mistake", lineId: "L1", note: "x".repeat(81) })).toBeNull();
    expect(parseAskEvent({ tool: "highlight", lineId: "L1", x: 10, y: 20 })).toBeNull(); // no pixels
    expect(parseAskEvent({ tool: "nuke" })).toBeNull();
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });
});

describe("AudioMessage", () => {
  it("parses server messages", () => {
    expect(AudioMessage.parse({ type: "gate", ask: true })).toEqual({ type: "gate", ask: true });
    expect(AudioMessage.safeParse({ type: "gate" }).success).toBe(false);
  });
});
