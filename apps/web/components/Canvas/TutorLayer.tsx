"use client";

import { bboxToWorldRect } from "@/lib/coords";
import { useStore } from "@/lib/store";
import { tutorLayerVisible, tutorMarks } from "@/lib/tutorStore";
import { notebookPages } from "./notebook";

/**
 * The tutor's own layer, mounted in tldraw's `OnTheCanvas` slot. That slot lives inside
 * the camera-transformed HTML layer, so marks are placed in world units and pan/zoom
 * moves them with a single CSS transform: O(1) per camera change, no re-render.
 * Re-renders happen only when marks change: O(P + A).
 */
export function TutorLayer() {
  const marks = useStore(tutorMarks);
  const pages = useStore(notebookPages);
  const visible = useStore(tutorLayerVisible);
  if (!visible || marks.size === 0) return null;

  const rectById = new Map(pages.map((p) => [p.id, p.rect]));
  return (
    <div className="tutor-layer" aria-hidden>
      {[...marks.values()].map((m) => {
        const page = rectById.get(m.pageId);
        if (!page) return null; // unknown page: drop, never guess a position
        const r = bboxToWorldRect(m.bbox, page);
        return (
          <div
            key={m.id}
            className={`tutor-mark tutor-${m.kind}`}
            style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
          />
        );
      })}
    </div>
  );
}
