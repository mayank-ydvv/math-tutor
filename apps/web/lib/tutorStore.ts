import type { BBox } from "./coords";
import { createStore } from "./store";

/**
 * Marks the tutor draws on its own layer (never on student ink). Positions are page coords.
 * Later phases add mistake / handwriting / graph marks.
 */
export type TutorMark =
  | { id: string; kind: "highlight"; pageId: string; bbox: BBox }
  | { id: string; kind: "mistake"; pageId: string; bbox: BBox; lineId: string; note: string }
  /** A line written by the tutor below `anchor`, in the student's pen colour. */
  | { id: string; kind: "handwriting"; pageId: string; bbox: BBox; latex: string; color: string; anchor: string }
  /** A plot of y = expr (function-plot syntax) beside `anchor`. */
  | { id: string; kind: "graph"; pageId: string; bbox: BBox; expr: string; xRange?: [number, number]; anchor: string }
  /** Outline of a region that was just exported or checked (debug + region tool feedback). */
  | { id: string; kind: "region"; pageId: string; bbox: BBox };

/** id → mark. Updates replace the Map (O(A)), but they are rare: one per tool call. */
export const tutorMarks = createStore<ReadonlyMap<string, TutorMark>>(new Map());
export const tutorLayerVisible = createStore(true);

export function putMark(mark: TutorMark): void {
  tutorMarks.set((prev) => new Map(prev).set(mark.id, mark));
}

export function removeMark(id: string): void {
  tutorMarks.set((prev) => {
    if (!prev.has(id)) return prev;
    const next = new Map(prev);
    next.delete(id);
    return next;
  });
}

/** Show a mark for `ms`, then remove it. */
export function flashMark(mark: TutorMark, ms = 2500): void {
  putMark(mark);
  setTimeout(() => removeMark(mark.id), ms);
}

/** Remove every mark matching `pred`. O(A); only called when lines change. */
export function removeMarksWhere(pred: (m: TutorMark) => boolean): void {
  tutorMarks.set((prev) => {
    const next = new Map([...prev].filter(([, m]) => !pred(m)));
    return next.size === prev.size ? prev : next;
  });
}

export function mistakeMarkId(pageId: string, lineId: string): string {
  return `mk-${pageId}-${lineId}`;
}
