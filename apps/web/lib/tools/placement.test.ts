import { describe, expect, it } from "vitest";
import type { BBox } from "@/lib/coords";
import type { TutorMark } from "@/lib/tutorStore";
import { GRAPH_W, markFootprint, placeGraph } from "./placement";

const A4 = 297 / 210;
const hit = (a: BBox, b: BBox) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const inPage = (b: BBox) => b[0] >= 0 && b[1] >= 0 && b[2] <= 1000 && b[3] <= 1000;

describe("markFootprint", () => {
  it("covers a mistake's circle and the note beside it", () => {
    const m: TutorMark = { id: "m", kind: "mistake", pageId: "p", bbox: [60, 110, 250, 150], lineId: "L2", note: "added instead of subtracted 3" };
    const [circle, note] = markFootprint(m, A4) as [BBox, BBox];
    expect(circle[0]).toBeLessThan(60);
    expect(circle[2]).toBeGreaterThan(250);
    expect(note[0]).toBeGreaterThan(circle[2]);
    expect(note[2] - note[0]).toBe(220);
  });

  it("puts the note below when the line runs to the right edge", () => {
    const m: TutorMark = { id: "m", kind: "mistake", pageId: "p", bbox: [100, 110, 900, 150], lineId: "L2", note: "x" };
    const [circle, note] = markFootprint(m, A4) as [BBox, BBox];
    expect(note[1]).toBeGreaterThan(circle[3]);
  });

  it("ignores region overlays and passes other marks through", () => {
    expect(markFootprint({ id: "r", kind: "region", pageId: "p", bbox: [0, 0, 500, 500] }, A4)).toEqual([]);
    expect(markFootprint({ id: "h", kind: "highlight", pageId: "p", bbox: [1, 2, 3, 4] }, A4)).toEqual([[1, 2, 3, 4]]);
  });
});

describe("placeGraph", () => {
  it("goes right beside the line on an empty page", () => {
    const b = placeGraph([100, 300, 400, 340], A4);
    expect(b[0]).toBe(416);
    expect(b[2] - b[0]).toBe(GRAPH_W);
  });

  it("goes below when the line is too wide to have room beside it", () => {
    const b = placeGraph([100, 300, 900, 340], A4);
    expect(b[1]).toBeGreaterThan(340);
    expect(inPage(b)).toBe(true);
  });

  it("never covers a mistake note (the demo page: 2x+3=7, 2x=10 circled, x=5)", () => {
    const l1: BBox = [60, 30, 240, 60];
    const l2: BBox = [60, 70, 230, 100];
    const l3: BBox = [60, 110, 160, 140];
    const mistake: TutorMark = { id: "m", kind: "mistake", pageId: "p", bbox: l2, lineId: "L2", note: "added instead of subtracted 3" };
    const obstacles = [l1, l2, l3, ...markFootprint(mistake, A4)];
    const b = placeGraph(l1, A4, obstacles);
    expect(obstacles.some((o) => hit(b, o))).toBe(false);
    expect(inPage(b)).toBe(true);
  });

  it("puts a second graph next to the first instead of on top of it", () => {
    const line: BBox = [60, 30, 240, 60];
    const first = placeGraph(line, A4, [line]);
    const second = placeGraph(line, A4, [line, first]);
    expect(hit(first, second)).toBe(false);
  });

  it("still places the graph on a full page rather than dropping it", () => {
    const b = placeGraph([100, 300, 400, 340], A4, [[0, 0, 1000, 1000]]);
    expect(inPage(b)).toBe(true);
  });
});
