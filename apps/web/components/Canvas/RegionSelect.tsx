"use client";

import { useState } from "react";
import { useEditor } from "tldraw";
import { worldRectToBBox } from "@/lib/coords";
import { pageAt } from "@/lib/pages";
import { flashMark } from "@/lib/tutorStore";
import { exportRegion, notebookPages } from "./notebook";
import { busy, regionMode, setLastExport } from "./sessionState";

interface Drag {
  /** Container's screen offset, captured on pointerdown. */
  left: number;
  top: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Drag a rectangle over the page to export it as WebP. Mounted in `InFrontOfTheCanvas`. */
export function RegionSelect() {
  const editor = useEditor();
  const [drag, setDrag] = useState<Drag | null>(null);

  const finish = async (d: Drag) => {
    regionMode.set(false);
    setDrag(null);
    const a = editor.screenToPage({ x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1) });
    const b = editor.screenToPage({ x: Math.max(d.x0, d.x1), y: Math.max(d.y0, d.y1) });
    const page = pageAt(notebookPages.get(), (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (!page || b.x - a.x < 4 || b.y - a.y < 4) return;

    // Clip to the page so the export never includes the gap or a neighbouring page.
    const x0 = Math.max(a.x, page.rect.x);
    const y0 = Math.max(a.y, page.rect.y);
    const x1 = Math.min(b.x, page.rect.x + page.rect.w);
    const y1 = Math.min(b.y, page.rect.y + page.rect.h);
    const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const bbox = worldRectToBBox(rect, page.rect);

    busy.set("Exporting region…");
    try {
      const img = await exportRegion(editor, rect);
      setLastExport({
        url: URL.createObjectURL(img.blob),
        w: img.w,
        h: img.h,
        bytes: img.blob.size,
        bbox,
        pageIndex: page.index,
      });
      flashMark({ id: `region-${Date.now()}`, kind: "region", pageId: page.id, bbox });
    } finally {
      busy.set(null);
    }
  };

  return (
    <div
      className="region-select"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const { left, top } = e.currentTarget.getBoundingClientRect();
        setDrag({ left, top, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, x1: e.clientX, y1: e.clientY })}
      onPointerUp={() => drag && void finish(drag)}
      onKeyDown={(e) => e.key === "Escape" && regionMode.set(false)}
      role="application"
      aria-label="Drag to select a region to export"
      tabIndex={-1}
    >
      {drag ? (
        <div
          className="region-select-box"
          style={{
            left: Math.min(drag.x0, drag.x1) - drag.left,
            top: Math.min(drag.y0, drag.y1) - drag.top,
            width: Math.abs(drag.x1 - drag.x0),
            height: Math.abs(drag.y1 - drag.y0),
          }}
        />
      ) : (
        <p className="region-select-hint">Drag over the page to export a region · Esc to cancel</p>
      )}
    </div>
  );
}
