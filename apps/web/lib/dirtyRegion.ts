import { PAGE_UNITS, type BBox } from "./coords";

/**
 * Tracks, per notebook page, the union bbox (page coords) of ink added since the
 * last check, so a pen-idle check OCRs only what changed.
 */
export class DirtyRegions {
  private readonly boxes = new Map<string, BBox>();

  /** Grow the page's dirty box by one bbox. O(1). */
  addBox(pageId: string, [x0, y0, x1, y1]: BBox): void {
    const cur = this.boxes.get(pageId);
    this.boxes.set(
      pageId,
      cur
        ? [Math.min(cur[0], x0), Math.min(cur[1], y0), Math.max(cur[2], x1), Math.max(cur[3], y1)]
        : [x0, y0, x1, y1],
    );
  }

  /** Grow by raw points [x, y, ...]. O(n) in the new points only. */
  addPoints(pageId: string, points: ReadonlyArray<readonly number[]>): void {
    if (points.length === 0) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x = 0, y = 0] of points) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    this.addBox(pageId, [x0, y0, x1, y1]);
  }

  isEmpty(): boolean {
    return this.boxes.size === 0;
  }

  /** Pages with pending changes. O(P dirty). */
  pageIds(): string[] {
    return [...this.boxes.keys()];
  }

  /** Remove and return the page's dirty box, padded and clamped to the page. O(1). */
  take(pageId: string, pad = 0): BBox | null {
    const box = this.boxes.get(pageId);
    if (!box) return null;
    this.boxes.delete(pageId);
    return padBBox(box, pad);
  }
}

/** Pad a page-coords bbox on every side and clamp it to the page. O(1). */
export function padBBox([x0, y0, x1, y1]: BBox, pad: number): BBox {
  const c = (v: number) => Math.min(PAGE_UNITS, Math.max(0, v));
  return [c(x0 - pad), c(y0 - pad), c(x1 + pad), c(y1 + pad)];
}
