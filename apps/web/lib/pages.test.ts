import { describe, expect, it } from "vitest";
import { A4_ASPECT, PAGE_GAP, nextPageRect, pageAt, type NotebookPage } from "./pages";

function stack(aspects: number[]): NotebookPage[] {
  const pages: NotebookPage[] = [];
  aspects.forEach((a, index) => {
    pages.push({ id: `p${index}`, index, kind: "pdf", rect: nextPageRect(pages, a) });
  });
  return pages;
}

describe("nextPageRect", () => {
  it("starts at the origin and stacks pages with a gap", () => {
    const pages = stack([A4_ASPECT, 0.75, A4_ASPECT]);
    expect(pages[0]!.rect).toEqual({ x: 0, y: 0, w: 1000, h: 1414 });
    expect(pages[1]!.rect.y).toBe(1414 + PAGE_GAP);
    expect(pages[1]!.rect.h).toBe(750);
    expect(pages[2]!.rect.y).toBe(1414 + PAGE_GAP + 750 + PAGE_GAP);
  });
});

describe("pageAt", () => {
  const pages = stack([A4_ASPECT, 0.75, A4_ASPECT, 1]);

  it("finds the page under a point", () => {
    expect(pageAt(pages, 500, 10)?.id).toBe("p0");
    expect(pageAt(pages, 500, 1414 + PAGE_GAP + 1)?.id).toBe("p1");
    const last = pages[3]!.rect;
    expect(pageAt(pages, 999, last.y + last.h)?.id).toBe("p3");
  });

  it("returns null in gaps and off the paper", () => {
    expect(pageAt(pages, 500, 1414 + PAGE_GAP / 2)).toBeNull();
    expect(pageAt(pages, -1, 10)).toBeNull();
    expect(pageAt(pages, 500, -5)).toBeNull();
    expect(pageAt([], 0, 0)).toBeNull();
  });
});
