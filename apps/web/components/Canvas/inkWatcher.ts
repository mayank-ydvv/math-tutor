import type { Editor, TLDrawShape, TLRecord } from "tldraw";
import { worldRectToBBox, type BBox } from "@/lib/coords";
import { pageAt } from "@/lib/pages";
import { notebookPages } from "./notebook";

function isDraw(r: TLRecord): r is TLDrawShape {
  return r.typeName === "shape" && r.type === "draw";
}

/**
 * Report each finished stroke as (pageId, bbox in page coords), and every pen change as
 * activity (for the idle timer). Bounds are computed once per stroke, when it completes,
 * so total work is O(points drawn), not O(points × updates). Page lookup is O(log P).
 */
export function watchInk(
  editor: Editor,
  onStroke: (pageId: string, bbox: BBox) => void,
  onActivity: () => void,
): () => void {
  const report = (shape: TLDrawShape) => {
    const b = editor.getShapePageBounds(shape.id);
    if (!b) return;
    const page = pageAt(notebookPages.get(), b.center.x, b.center.y);
    if (page) onStroke(page.id, worldRectToBBox(b, page.rect));
  };

  return editor.store.listen(
    ({ changes }) => {
      let active = false;
      for (const rec of Object.values(changes.added)) {
        if (!isDraw(rec)) continue;
        active = true;
        if (rec.props.isComplete) report(rec);
      }
      for (const [from, to] of Object.values(changes.updated)) {
        if (!isDraw(to)) continue;
        active = true;
        if (to.props.isComplete && !(from as TLDrawShape).props.isComplete) report(to);
      }
      if (active) onActivity();
    },
    { source: "user", scope: "document" },
  );
}
