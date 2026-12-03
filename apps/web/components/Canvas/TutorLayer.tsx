"use client";

import { bboxToWorldRect } from "@/lib/coords";
import { useStore } from "@/lib/store";
import { CIRCLE_PAD, NOTE_GAP, noteBesideCircle } from "@/lib/tools/placement";
import { tutorLayerVisible, tutorMarks, type TutorMark } from "@/lib/tutorStore";
import { GraphMark } from "./GraphMark";
import { HandwritingMark } from "./HandwritingMark";
import { notebookPages } from "./notebook";

function Mark({ mark, page }: { mark: TutorMark; page: { x: number; y: number; w: number; h: number } }) {
  const r = bboxToWorldRect(mark.bbox, page);
  if (mark.kind === "handwriting") return <HandwritingMark mark={mark} rect={r} />;
  if (mark.kind === "graph") return <GraphMark mark={mark} rect={r} />;
  if (mark.kind !== "mistake") {
    return (
      <div className={`tutor-mark tutor-${mark.kind}`} style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />
    );
  }
  // A hand-drawn-looking red ellipse around the line, with the note beside it (or below
  // it when the line runs close to the right edge of the page).
  const x = r.x - CIRCLE_PAD;
  const y = r.y - CIRCLE_PAD;
  const w = r.w + 2 * CIRCLE_PAD;
  const h = r.h + 2 * CIRCLE_PAD;
  const noteRight = noteBesideCircle(mark.bbox); // the rule graph placement uses too
  return (
    <>
      <svg className="tutor-mistake" style={{ left: x, top: y, width: w, height: h }} viewBox={`0 0 ${w} ${h}`}>
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 3} ry={h / 2 - 3} transform={`rotate(-1.5 ${w / 2} ${h / 2})`} />
      </svg>
      <p
        className="tutor-note"
        style={noteRight ? { left: x + w + NOTE_GAP, top: r.y } : { left: r.x, top: y + h + 4 }}
        role="note"
      >
        {mark.note}
      </p>
    </>
  );
}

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
    <div className="tutor-layer">
      {[...marks.values()].map((m) => {
        const page = rectById.get(m.pageId);
        return page ? <Mark key={m.id} mark={m} page={page} /> : null; // unknown page: never guess
      })}
    </div>
  );
}
