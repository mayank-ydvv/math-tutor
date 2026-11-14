import { describe, expect, it } from "vitest";
import { fitWithin } from "./image";

describe("fitWithin", () => {
  it("shrinks the long edge to 1600 and keeps aspect", () => {
    expect(fitWithin({ w: 4032, h: 3024 })).toEqual({ w: 1600, h: 1200 });
    expect(fitWithin({ w: 3024, h: 4032 })).toEqual({ w: 1200, h: 1600 });
  });

  it("never upscales", () => {
    expect(fitWithin({ w: 800, h: 600 })).toEqual({ w: 800, h: 600 });
  });

  it("respects a custom max and never returns 0", () => {
    expect(fitWithin({ w: 10_000, h: 1 }, 100)).toEqual({ w: 100, h: 1 });
  });
});
