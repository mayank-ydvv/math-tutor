import type { BBox } from "./coords";
import { createStore } from "./store";

export interface LineInfo {
  latex: string;
  bbox: BBox;
}

/**
 * OCR lines per page: pageId → (lineId → line). The agent refers to lines by id only;
 * this map turns an id into a position (spec §8.5). Lookups are O(1); merging a batch
 * of k lines is O(k) (the changed page's Map is copied so React sees a new value).
 */
export const pageLines = createStore<ReadonlyMap<string, ReadonlyMap<string, LineInfo>>>(new Map());

export function mergeLines(pageId: string, lines: ReadonlyArray<{ id: string } & LineInfo>): void {
  pageLines.set((prev) => {
    const page = new Map(prev.get(pageId) ?? []);
    for (const { id, latex, bbox } of lines) page.set(id, { latex, bbox });
    return new Map(prev).set(pageId, page);
  });
}

/** Forget erased / rewritten lines. O(k). */
export function removeLines(pageId: string, ids: readonly string[]): void {
  if (ids.length === 0) return;
  pageLines.set((prev) => {
    const page = prev.get(pageId);
    if (!page) return prev;
    const next = new Map(page);
    for (const id of ids) next.delete(id);
    return new Map(prev).set(pageId, next);
  });
}

export function lineBBox(pageId: string, lineId: string): BBox | null {
  return pageLines.get().get(pageId)?.get(lineId)?.bbox ?? null;
}

/** Lines of a page, top to bottom, as sent to /ask. O(L log L). */
export function linesForAsk(pageId: string): Array<{ id: string; latex: string }> {
  const page = pageLines.get().get(pageId);
  if (!page) return [];
  return [...page.entries()]
    .sort(([, a], [, b]) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])
    .map(([id, l]) => ({ id, latex: l.latex }));
}
