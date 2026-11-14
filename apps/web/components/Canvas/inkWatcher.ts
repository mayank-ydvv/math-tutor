import type { Editor, TLDrawShape, TLRecord, TLShapeId } from "tldraw";
import { worldRectToBBox, type BBox } from "@/lib/coords";
import { pageAt } from "@/lib/pages";
import { notebookPages } from "./notebook";

type InkShape = Extract<TLRecord, { typeName: "shape" }>;

function isDraw(r: TLRecord): r is TLDrawShape {
  return r.typeName === "shape" && r.type === "draw";
}

/** Student ink: pen strokes, and typed math lines (which count as written, finished lines). */
function isInk(r: TLRecord): r is InkShape {
  return isDraw(r) || (r.typeName === "shape" && r.type === "image" && r.meta.typedMath === true);
}

function isComplete(r: InkShape): boolean {
  return r.type !== "draw" || (r as TLDrawShape).props.isComplete;
}

/**
 * Report each finished or erased stroke as (pageId, bbox in page coords), and every pen
 * change as activity (for the idle timer). Bounds are computed once per stroke, when it
 * completes, and remembered so an erase can mark the same area dirty: total work is
 * O(points drawn), not O(points × updates). Page lookup is O(log P).
 */
export function watchInk(
  editor: Editor,
  onStroke: (pageId: string, bbox: BBox) => void,
  onActivity: () => void,
): () => void {
  const known = new Map<TLShapeId, { pageId: string; bbox: BBox }>();
  const locate = (shape: InkShape) => {
    const b = editor.getShapePageBounds(shape.id);
    if (!b) return null;
    const page = pageAt(notebookPages.get(), b.center.x, b.center.y);
    return page ? { pageId: page.id, bbox: worldRectToBBox(b, page.rect) } : null;
  };
  const report = (shape: InkShape) => {
    const hit = locate(shape);
    if (!hit) return;
    known.set(shape.id, hit);
    onStroke(hit.pageId, hit.bbox);
  };
  // Strokes restored from storage: remember where they are, so erasing them counts. O(S) once.
  for (const shape of editor.getCurrentPageShapes()) {
    if (isInk(shape)) {
      const hit = locate(shape);
      if (hit) known.set(shape.id, hit);
    }
  }

  return editor.store.listen(
    ({ changes }) => {
      let active = false;
      for (const rec of Object.values(changes.added)) {
        if (!isInk(rec)) continue;
        active = true;
        if (isComplete(rec)) report(rec);
      }
      for (const [from, to] of Object.values(changes.updated)) {
        if (!isDraw(to)) continue;
        active = true;
        if (to.props.isComplete && !(from as TLDrawShape).props.isComplete) report(to);
      }
      for (const rec of Object.values(changes.removed)) {
        if (!isInk(rec)) continue;
        const was = known.get(rec.id);
        known.delete(rec.id);
        if (was) {
          active = true;
          onStroke(was.pageId, was.bbox); // erased ink changes the page too
        }
      }
      if (active) onActivity();
    },
    { source: "user", scope: "document" },
  );
}
