import { describe, expect, it } from "vitest";
import { latexToSvg } from "./mathjax";
import { standaloneSvg, svgAspect, svgDataUrl } from "./typedMath";

describe("typed math helpers", () => {
  it("reads the aspect from a MathJax viewBox", async () => {
    const svg = await latexToSvg("2x + 3 = 7");
    expect(svgAspect(svg)).toBeGreaterThan(2);
    expect(svgAspect("<svg>")).toBe(4);
  });

  it("makes a sized, coloured, standalone svg", async () => {
    const out = standaloneSvg(await latexToSvg("x^2"), 80, 40, "#4465e9");
    expect(out).toContain('width="80.0"');
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).not.toContain("currentColor");
    expect(out).toContain("#4465e9");
    expect(svgDataUrl(out).startsWith("data:image/svg+xml;base64,")).toBe(true);
  });
});
