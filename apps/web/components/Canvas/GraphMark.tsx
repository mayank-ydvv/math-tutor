"use client";

import { useEffect, useRef, useState } from "react";
import type { Rect } from "@/lib/coords";

type Mark = { id: string; expr: string; xRange?: [number, number] };

/** A plot of y = expr beside the line (spec §4: function-plot, loaded on demand). */
export function GraphMark({ mark, rect }: { mark: Mark; rect: Rect }) {
  const target = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let live = true;
    void import("function-plot").then(({ default: functionPlot }) => {
      if (!live) return;
      try {
        el.replaceChildren();
        functionPlot({
          target: el,
          width: Math.round(rect.w),
          height: Math.round(rect.h),
          grid: true,
          disableZoom: true,
          xAxis: { domain: mark.xRange ?? [-5, 5] },
          data: [{ fn: mark.expr, graphType: "polyline", color: "#2f5bd3" }],
        });
      } catch {
        setFailed(true);
      }
    });
    return () => {
      live = false;
      el.replaceChildren();
    };
  }, [mark.expr, mark.xRange, rect.w, rect.h]);

  return (
    <figure className="tutor-graph" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
      <div ref={target} aria-hidden />
      <figcaption>{failed ? `Can't plot y = ${mark.expr}` : `y = ${mark.expr}`}</figcaption>
    </figure>
  );
}
