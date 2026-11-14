import { describe, expect, it } from "vitest";
import {
  MAX_BASELINE_PX,
  MAX_ROTATE_DEG,
  estimateWidth,
  glyphJitter,
  groupJitter,
  isPlainText,
  penColorHex,
  placeBelow,
  revealMs,
  seededRandom,
} from "./handwriting";

describe("seededRandom", () => {
  it("is deterministic per seed and in [0, 1)", () => {
    const a = seededRandom("hw-p1-L2-0");
    const b = seededRandom("hw-p1-L2-0");
    const xs = Array.from({ length: 50 }, a);
    expect(xs).toEqual(Array.from({ length: 50 }, b));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seededRandom("other")()).not.toBe(xs[0]);
  });
});

describe("glyphJitter", () => {
  it("stays within ±2° and ±1.5 px absolute baseline", () => {
    const { rotate, dy } = glyphJitter("id-1", "x = 2 + 3y");
    expect(rotate).toHaveLength(10);
    expect(rotate.every((r) => Math.abs(r) <= MAX_ROTATE_DEG)).toBe(true);
    let y = 0;
    for (const d of dy) {
      y += d;
      expect(Math.abs(y)).toBeLessThanOrEqual(MAX_BASELINE_PX + 0.02);
    }
  });

  it("is identical across calls (same on every device)", () => {
    expect(glyphJitter("a", "x=2")).toEqual(glyphJitter("a", "x=2"));
    expect(groupJitter("a")).toEqual(groupJitter("a"));
  });
});

describe("placement", () => {
  it("goes directly below the line, left-aligned, same height", () => {
    const box = placeBelow([100, 200, 500, 240], 0, 300);
    expect(box[0]).toBe(100);
    expect(box[1]).toBeGreaterThan(240);
    expect(box[3] - box[1]).toBe(40);
  });

  it("stacks later lines and clamps to the page", () => {
    const first = placeBelow([100, 200, 500, 240], 0, 300);
    const second = placeBelow([100, 200, 500, 240], 1, 300);
    expect(second[1]).toBeGreaterThan(first[3]);
    expect(placeBelow([900, 980, 990, 995], 0, 500)[2]).toBeLessThanOrEqual(1000);
  });
});

describe("helpers", () => {
  it("routes plain lines to the font and TeX to MathJax", () => {
    expect(isPlainText("x = 2")).toBe(true);
    expect(isPlainText("x^2 = 4")).toBe(false);
    expect(isPlainText("\\frac{1}{2}")).toBe(false);
  });

  it("reveals in 300-600 ms", () => {
    expect(revealMs("x")).toBeGreaterThanOrEqual(300);
    expect(revealMs("x".repeat(200))).toBe(600);
  });

  it("maps pen colours and never uses white", () => {
    expect(penColorHex("blue")).toBe("#4465e9");
    expect(penColorHex("white")).toBe("#1d1d1d");
    expect(penColorHex(undefined)).toBe("#1d1d1d");
  });

  it("estimates a width from visible characters", () => {
    expect(estimateWidth("\\frac{x}{2}", 40)).toBeLessThan(estimateWidth("x + y + z + w", 40));
  });
});
