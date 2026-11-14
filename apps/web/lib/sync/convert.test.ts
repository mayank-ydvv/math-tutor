import { describe, expect, it } from "vitest";
import type { TutorMark } from "@/lib/tutorStore";
import { diffMarks, fromPagePoints, toPagePoints } from "./convert";

const mistake: TutorMark = { id: "mk", kind: "mistake", pageId: "p", bbox: [1, 2, 3, 4], lineId: "L2", note: "sign" };
const highlight: TutorMark = { id: "hl", kind: "highlight", pageId: "p", bbox: [1, 2, 3, 4] };

describe("diffMarks", () => {
  it("reports added and removed synced marks only", () => {
    const a = new Map([["hl", highlight]]);
    const b = new Map<string, TutorMark>([["hl", highlight], ["mk", mistake]]);
    expect(diffMarks(a, b)).toEqual({ added: [mistake], removed: [] });
    expect(diffMarks(b, a)).toEqual({ added: [], removed: ["mk"] });
    expect(diffMarks(new Map(), new Map([["hl", highlight]]))).toEqual({ added: [], removed: [] });
  });
});

describe("stroke points", () => {
  const page = { x: 0, y: 1462, w: 1000, h: 1414 };
  it("round-trips world → page → world", () => {
    const pts = [{ x: 0, y: 0, z: 0.4 }, { x: 50, y: 10, z: 0.6 }, { x: 120, y: -5 }];
    const stored = toPagePoints(pts, 200, 1700, page);
    expect(stored[0]).toEqual([200, +(((1700 - 1462) / 1414) * 1000).toFixed(2), 0.4]);
    const back = fromPagePoints(stored, page);
    expect(back.x).toBeCloseTo(200, 0);
    expect(back.y).toBeCloseTo(1695, 0);
    expect(back.points[1]!.x).toBeCloseTo(50, 0);
    expect(back.points[2]!.z).toBe(0.5);
  });

  it("lands on the same page line on a differently placed page", () => {
    const stored = toPagePoints([{ x: 0, y: 0 }], 500, 1462 + 707, page);
    const other = { x: 0, y: 0, w: 1000, h: 1414 }; // same page, first on another device
    expect(fromPagePoints(stored, other).y).toBeCloseTo(707, 0);
  });
});
