import { describe, expect, it } from "vitest";
import {
  bboxToWorldRect,
  pageToWorld,
  toPage,
  toScreen,
  worldRectToBBox,
  worldToPage,
  type Viewport,
} from "./coords";

const ZOOMS = [0.5, 1, 2.5];
const SCREENS = [
  { name: "phone", w: 390, h: 844, container: { x: 0, y: 56 } },
  { name: "tablet", w: 1024, h: 1366, container: { x: 0, y: 0 } },
  { name: "laptop", w: 1440, h: 900, container: { x: 0, y: 0 }, sidePanel: 360 },
];
// An A4-ish page placed below another page in world space.
const PAGE = { x: 0, y: 1462, w: 1000, h: 1414 };

function viewportFor(screen: (typeof SCREENS)[number], z: number): Viewport {
  // Center the page on screen, like the app does after an import.
  const visibleW = screen.w - (screen.sidePanel ?? 0);
  return {
    camera: {
      x: visibleW / 2 / z - (PAGE.x + PAGE.w / 2),
      y: screen.h / 2 / z - (PAGE.y + PAGE.h / 2),
      z,
    },
    container: screen.container,
    page: PAGE,
  };
}

describe("toPage / toScreen", () => {
  for (const screen of SCREENS) {
    for (const z of ZOOMS) {
      it(`round-trips within 0.5 px on ${screen.name} at zoom ${z}`, () => {
        const vp = viewportFor(screen, z);
        for (let i = 0; i < 200; i++) {
          const sx = (i * 37.3) % screen.w;
          const sy = (i * 91.7) % screen.h;
          const p = toPage(sx, sy, vp);
          const s = toScreen(p.x, p.y, vp);
          expect(Math.abs(s.x - sx)).toBeLessThan(0.5);
          expect(Math.abs(s.y - sy)).toBeLessThan(0.5);
        }
      });
    }
  }

  it("maps the page corners to 0 and 1000", () => {
    const vp = viewportFor(SCREENS[1]!, 1);
    const topLeft = toScreen(0, 0, vp);
    const bottomRight = toScreen(1000, 1000, vp);
    expect(toPage(topLeft.x, topLeft.y, vp)).toEqual({ x: 0, y: 0 });
    const br = toPage(bottomRight.x, bottomRight.y, vp);
    expect(br.x).toBeCloseTo(1000);
    expect(br.y).toBeCloseTo(1000);
  });

  it("puts the same page point on the same line across devices", () => {
    // A mark at page (500, 300) is 30% down the page on every screen and zoom.
    for (const screen of SCREENS) {
      for (const z of ZOOMS) {
        const vp = viewportFor(screen, z);
        const top = toScreen(500, 0, vp).y;
        const bottom = toScreen(500, 1000, vp).y;
        const mark = toScreen(500, 300, vp).y;
        expect((mark - top) / (bottom - top)).toBeCloseTo(0.3);
      }
    }
  });
});

describe("page ↔ world", () => {
  it("scales each axis independently", () => {
    expect(pageToWorld(500, 500, PAGE)).toEqual({ x: 500, y: 1462 + 707 });
    expect(worldToPage(1000, 1462 + 1414, PAGE)).toEqual({ x: 1000, y: 1000 });
  });

  it("converts bboxes both ways, rounding outward and clamping", () => {
    const r = bboxToWorldRect([100, 200, 300, 400], PAGE);
    expect(worldRectToBBox(r, PAGE)).toEqual([100, 200, 300, 400]);
    expect(worldRectToBBox({ x: -50, y: 1400, w: 2000, h: 10_000 }, PAGE)).toEqual([0, 0, 1000, 1000]);
    expect(worldRectToBBox({ x: 10.4, y: 1462.5, w: 0.2, h: 0.2 }, PAGE)).toEqual([10, 0, 11, 1]);
  });
});
