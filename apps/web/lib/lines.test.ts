import { beforeEach, describe, expect, it } from "vitest";
import { lineBBox, linesForAsk, mergeLines, pageLines } from "./lines";

describe("line map", () => {
  beforeEach(() => pageLines.set(new Map()));

  it("maps line ids to bboxes per page", () => {
    mergeLines("p1", [{ id: "L1", latex: "2x+3=7", bbox: [100, 200, 500, 240] }]);
    mergeLines("p2", [{ id: "L1", latex: "y", bbox: [0, 0, 1, 1] }]);
    expect(lineBBox("p1", "L1")).toEqual([100, 200, 500, 240]);
    expect(lineBBox("p2", "L1")).toEqual([0, 0, 1, 1]);
    expect(lineBBox("p1", "L9")).toBeNull();
    expect(lineBBox("nope", "L1")).toBeNull();
  });

  it("updates changed lines and lists them top to bottom", () => {
    mergeLines("p1", [
      { id: "L2", latex: "2x=10", bbox: [100, 260, 400, 300] },
      { id: "L1", latex: "2x+3=7", bbox: [100, 200, 500, 240] },
    ]);
    mergeLines("p1", [{ id: "L2", latex: "2x=4", bbox: [100, 260, 400, 300] }]);
    expect(linesForAsk("p1")).toEqual([
      { id: "L1", latex: "2x+3=7" },
      { id: "L2", latex: "2x=4" },
    ]);
  });
});
