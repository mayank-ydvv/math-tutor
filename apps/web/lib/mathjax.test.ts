import { describe, expect, it } from "vitest";
import { latexToSvg } from "./mathjax";

describe("latexToSvg", () => {
  it("renders TeX to self-contained SVG paths", async () => {
    const svg = await latexToSvg("\\frac{1}{s+2}");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<path");
    expect(svg).not.toContain("<use"); // fontCache: none → no shared glyph defs
  });

  it("does not render links", async () => {
    const svg = await latexToSvg("\\href{https://evil.example}{x}");
    expect(svg).not.toContain("evil.example");
  });
});
