import type { Rect } from "./coords";

/** World-space width of every notebook page. Height follows the source aspect ratio. */
export const PAGE_WIDTH = 1000;
/** A4 portrait, used for blank pages. */
export const A4_ASPECT = 297 / 210;
export const PAGE_GAP = 48;

export type PageKind = "blank" | "pdf" | "photo";

export interface NotebookPage {
  id: string;
  index: number;
  kind: PageKind;
  rect: Rect;
}

/** Where the next page goes: directly below the last one. O(1); `pages` is sorted by index. */
export function nextPageRect(pages: readonly NotebookPage[], aspect: number): Rect {
  const last = pages.at(-1);
  const y = last ? last.rect.y + last.rect.h + PAGE_GAP : 0;
  return { x: 0, y, w: PAGE_WIDTH, h: Math.round(PAGE_WIDTH * aspect) };
}

/**
 * The page containing a world point, or null in a gap / off the paper.
 * O(log P): pages are stacked top-to-bottom, so binary search on y.
 */
export function pageAt(pages: readonly NotebookPage[], wx: number, wy: number): NotebookPage | null {
  let lo = 0;
  let hi = pages.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = pages[mid]!;
    if (wy < p.rect.y) hi = mid - 1;
    else if (wy > p.rect.y + p.rect.h) lo = mid + 1;
    else return wx >= p.rect.x && wx <= p.rect.x + p.rect.w ? p : null;
  }
  return null;
}
