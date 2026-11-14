import { describe, expect, it } from "vitest";
import { DirtyRegions, padBBox } from "./dirtyRegion";

describe("DirtyRegions", () => {
  it("unions boxes per page", () => {
    const d = new DirtyRegions();
    d.addBox("a", [100, 100, 200, 150]);
    d.addBox("a", [150, 300, 400, 320]);
    d.addBox("b", [0, 0, 10, 10]);
    expect(d.take("a")).toEqual([100, 100, 400, 320]);
    expect(d.take("b")).toEqual([0, 0, 10, 10]);
  });

  it("builds a box from stroke points", () => {
    const d = new DirtyRegions();
    d.addPoints("a", [
      [120, 400, 0.5],
      [880, 520, 0.4],
      [500, 450, 0.6],
    ]);
    expect(d.take("a")).toEqual([120, 400, 880, 520]);
  });

  it("ignores empty point lists", () => {
    const d = new DirtyRegions();
    d.addPoints("a", []);
    expect(d.isEmpty()).toBe(true);
  });

  it("resets a page after take, leaving other pages alone", () => {
    const d = new DirtyRegions();
    d.addBox("a", [1, 1, 2, 2]);
    d.addBox("b", [1, 1, 2, 2]);
    d.take("a");
    expect(d.take("a")).toBeNull();
    expect(d.pageIds()).toEqual(["b"]);
    expect(d.isEmpty()).toBe(false);
  });

  it("pads and clamps on take", () => {
    const d = new DirtyRegions();
    d.addBox("a", [5, 500, 995, 600]);
    expect(d.take("a", 16)).toEqual([0, 484, 1000, 616]);
  });
});

describe("padBBox", () => {
  it("clamps to the 0-1000 page", () => {
    expect(padBBox([-10, 0, 1010, 1000], 5)).toEqual([0, 0, 1000, 1000]);
  });
});
