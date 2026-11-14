"use client";

import { useEffect, useState } from "react";
import type { Rect } from "@/lib/coords";
import { glyphJitter, groupJitter, isPlainText, revealMs } from "@/lib/handwriting";
import { latexToSvg } from "@/lib/mathjax";

type Mark = { id: string; latex: string; color: string };

/**
 * A line in the student's handwriting style, revealed left to right (spec §8.8).
 * Plain lines use the handwriting font with per-glyph jitter; TeX goes through MathJax
 * paths with one jitter for the group. Jitter is seeded by the mark id.
 */
export function HandwritingMark({ mark, rect }: { mark: Mark; rect: Rect }) {
  const plain = isPlainText(mark.latex);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (plain) return;
    let live = true;
    latexToSvg(mark.latex)
      .then((s) => live && setSvg(s))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [mark.latex, plain]);

  const style = {
    left: rect.x,
    top: rect.y,
    height: rect.h,
    color: mark.color,
    "--reveal": `${revealMs(mark.latex)}ms`,
  } as React.CSSProperties;

  if (plain || failed) {
    const text = plain ? mark.latex : mark.latex.replace(/[\\{}]/g, "");
    const { rotate, dy } = glyphJitter(mark.id, text);
    return (
      <svg className="hw hw-text" style={style} width={rect.w * 2} height={rect.h} aria-label={text}>
        <text
          x={0}
          y={rect.h * 0.8}
          fontSize={rect.h * 0.85}
          fill="currentColor"
          rotate={rotate.join(" ")}
          dy={dy.join(" ")}
        >
          {text}
        </text>
      </svg>
    );
  }
  if (!svg) return null; // reveal starts once the paths exist
  const g = groupJitter(mark.id);
  return (
    <div
      className="hw hw-math"
      style={{ ...style, transform: `rotate(${g.rotate}deg) translateY(${g.dy}px)` }}
      role="img"
      aria-label={mark.latex}
      // MathJax output from our own converter (base/ams/newcommand only): SVG paths, no links.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
