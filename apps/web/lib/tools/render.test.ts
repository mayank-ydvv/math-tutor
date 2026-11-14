import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audio/tts", () => ({ speak: vi.fn() }));

import { speak } from "@/lib/audio/tts";
import { conversation } from "@/lib/conversation";
import { mergeLines, pageLines } from "@/lib/lines";
import { tutorMarks } from "@/lib/tutorStore";
import { applyCheckResult, clearHighlights, placeGraph, renderToolCall } from "./render";

describe("renderToolCall", () => {
  beforeEach(() => {
    pageLines.set(new Map());
    tutorMarks.set(new Map());
    conversation.set([]);
    mergeLines("p1", [{ id: "L1", latex: "x", bbox: [100, 150, 500, 190] }]);
  });

  it("speaks and logs the reply", () => {
    expect(renderToolCall({ tool: "speak", text: "Recall the definition." }, { pageId: "p1" })).toBe(true);
    expect(speak).toHaveBeenCalledWith("Recall the definition.");
    expect(conversation.get().at(-1)).toMatchObject({ role: "tutor", text: "Recall the definition." });
  });

  it("highlights a known line at its OCR bbox", () => {
    renderToolCall({ tool: "highlight", lineId: "L1" }, { pageId: "p1" });
    expect([...tutorMarks.get().values()]).toEqual([
      { id: "hl-p1-L1", kind: "highlight", pageId: "p1", bbox: [100, 150, 500, 190] },
    ]);
  });

  it("drops a highlight for an unknown line or page", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(renderToolCall({ tool: "highlight", lineId: "L9" }, { pageId: "p1" })).toBe(false);
    expect(renderToolCall({ tool: "highlight", lineId: "L1" }, { pageId: "p2" })).toBe(false);
    expect(tutorMarks.get().size).toBe(0);
    warn.mockRestore();
  });

  it("clears only highlights", () => {
    renderToolCall({ tool: "highlight", lineId: "L1" }, { pageId: "p1" });
    tutorMarks.set((m) => new Map(m).set("r", { id: "r", kind: "region", pageId: "p1", bbox: [0, 0, 1, 1] }));
    clearHighlights();
    expect([...tutorMarks.get().keys()]).toEqual(["r"]);
  });
});

describe("applyCheckResult", () => {
  beforeEach(() => {
    pageLines.set(new Map());
    tutorMarks.set(new Map());
  });

  it("circles mistakes at their OCR line", () => {
    const n = applyCheckResult("p1", {
      lines: [
        { id: "L1", latex: "2x+3=7", bbox: [100, 200, 500, 240] },
        { id: "L2", latex: "2x=10", bbox: [100, 260, 400, 300] },
      ],
      mistakes: [{ lineId: "L2", note: "sign flipped when moving the 3" }],
      removed: [],
      cleared: [],
    });
    expect(n).toBe(1);
    expect(tutorMarks.get().get("mk-p1-L2")).toMatchObject({
      kind: "mistake",
      bbox: [100, 260, 400, 300],
      note: "sign flipped when moving the 3",
    });
  });

  it("removes erased lines with their marks and un-flags fixed lines", () => {
    applyCheckResult("p1", {
      lines: [
        { id: "L2", latex: "2x=10", bbox: [100, 260, 400, 300] },
        { id: "L3", latex: "x=9", bbox: [100, 320, 300, 360] },
      ],
      mistakes: [
        { lineId: "L2", note: "a" },
        { lineId: "L3", note: "b" },
      ],
      removed: [],
      cleared: [],
    });
    applyCheckResult("p1", {
      lines: [{ id: "L4", latex: "2x=4", bbox: [100, 260, 400, 300] }],
      mistakes: [],
      removed: ["L2"],
      cleared: ["L3"],
    });
    expect([...tutorMarks.get().keys()]).toEqual([]);
    expect(pageLines.get().get("p1")?.has("L2")).toBe(false);
    expect(pageLines.get().get("p1")?.has("L4")).toBe(true);
  });

  it("speaks a roast that comes with a mistake", () => {
    applyCheckResult("p1", {
      lines: [{ id: "L2", latex: "2x=10", bbox: [100, 260, 400, 300] }],
      mistakes: [{ lineId: "L2", note: "sign flipped", roast: "Ah yes, the self-flipping plus sign." }],
      removed: [],
      cleared: [],
    });
    expect(speak).toHaveBeenCalledWith("Ah yes, the self-flipping plus sign.");
  });

  it("ignores a mistake on an unknown line", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(renderToolCall({ tool: "mark_mistake", lineId: "L9", note: "x" }, { pageId: "p1" })).toBe(false);
    warn.mockRestore();
  });
});

describe("write_handwriting and draw_graph", () => {
  beforeEach(() => {
    pageLines.set(new Map());
    tutorMarks.set(new Map());
    mergeLines("p1", [{ id: "L3", latex: "2x=4", bbox: [100, 300, 400, 340] }]);
  });

  it("writes below the line in the pen colour and stacks further lines", () => {
    const ctx = { pageId: "p1", penColor: "#4465e9" };
    renderToolCall({ tool: "write_handwriting", afterLineId: "L3", latex: "x = 2" }, ctx);
    renderToolCall({ tool: "write_handwriting", afterLineId: "L3", latex: "\\therefore x = 2" }, ctx);
    const [a, b] = [...tutorMarks.get().values()];
    expect(a).toMatchObject({ kind: "handwriting", color: "#4465e9", anchor: "L3" });
    if (a?.kind !== "handwriting" || b?.kind !== "handwriting") throw new Error("expected handwriting");
    expect(a.bbox[0]).toBe(100);
    expect(a.bbox[1]).toBeGreaterThan(340);
    expect(b.bbox[1]).toBeGreaterThan(a.bbox[3]);
  });

  it("places a graph beside the line when it fits, else below", () => {
    expect(placeGraph([100, 300, 400, 340])[0]).toBe(416);
    const below = placeGraph([100, 300, 900, 340]);
    expect(below[1]).toBeGreaterThan(340);
    expect(below[2]).toBeLessThanOrEqual(1000);
  });

  it("draws a graph mark and drops unknown anchors", () => {
    expect(renderToolCall({ tool: "draw_graph", expr: "x^2", nearLineId: "L3", xRange: [-3, 3] }, { pageId: "p1" })).toBe(true);
    expect([...tutorMarks.get().values()][0]).toMatchObject({ kind: "graph", expr: "x^2", xRange: [-3, 3] });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(renderToolCall({ tool: "draw_graph", expr: "x", nearLineId: "L9" }, { pageId: "p1" })).toBe(false);
    warn.mockRestore();
  });
});
