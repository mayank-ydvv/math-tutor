import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/audio/tts", () => ({ speak: vi.fn() }));

import { speak } from "@/lib/audio/tts";
import { conversation } from "@/lib/conversation";
import { mergeLines, pageLines } from "@/lib/lines";
import { tutorMarks } from "@/lib/tutorStore";
import { clearHighlights, renderToolCall } from "./render";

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
