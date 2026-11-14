import { speak } from "@/lib/audio/tts";
import { addEntry } from "@/lib/conversation";
import type { BBox } from "@/lib/coords";
import { estimateWidth, placeBelow } from "@/lib/handwriting";
import { lineBBox, mergeLines, removeLines } from "@/lib/lines";
import { mistakeMarkId, putMark, removeMarksWhere, tutorMarks } from "@/lib/tutorStore";
import type { CheckResponse, ToolCall } from "./schema";

export interface RenderContext {
  pageId: string;
  /** Hex colour of the student's current pen, for the tutor's handwriting. */
  penColor?: string;
  /** Page height / width in world space, to give graphs a sensible on-page shape. */
  pageAspect?: number;
}

/** Remove last turn's highlights so only the current hint is lit. O(A). */
export function clearHighlights(): void {
  tutorMarks.set((prev) => {
    const next = new Map([...prev].filter(([, m]) => m.kind !== "highlight"));
    return next.size === prev.size ? prev : next;
  });
}

/**
 * Apply one tool call. Positions come only from the line-id map; a call that names an
 * unknown line is dropped, never guessed. O(1) per call.
 * Returns false when the call was dropped or isn't rendered yet.
 */
export function renderToolCall(call: ToolCall, ctx: RenderContext): boolean {
  switch (call.tool) {
    case "speak":
      addEntry("tutor", call.text);
      speak(call.text);
      return true;
    case "highlight": {
      const bbox = lineBBox(ctx.pageId, call.lineId);
      if (!bbox) {
        console.warn("dropped highlight for unknown line", call.lineId);
        return false;
      }
      putMark({ id: `hl-${ctx.pageId}-${call.lineId}`, kind: "highlight", pageId: ctx.pageId, bbox });
      return true;
    }
    case "mark_mistake":
      return markMistake(ctx.pageId, call.lineId, call.note);
    case "write_handwriting":
      return writeHandwriting(call.afterLineId, call.latex, ctx);
    case "draw_graph":
      return drawGraph(call.nearLineId, call.expr, call.xRange, ctx);
  }
}

function markMistake(pageId: string, lineId: string, note: string): boolean {
  const bbox = lineBBox(pageId, lineId);
  if (!bbox) {
    console.warn("dropped mistake for unknown line", lineId);
    return false;
  }
  putMark({ id: mistakeMarkId(pageId, lineId), kind: "mistake", pageId, bbox, lineId, note });
  return true;
}

/**
 * Apply a /check result: new line ids, erased lines (and their marks) gone, fixed lines
 * un-flagged, new mistakes circled. O(k) in the lines of the checked region.
 */
export function applyCheckResult(pageId: string, res: CheckResponse): number {
  mergeLines(pageId, res.lines);
  const gone = new Set([...res.removed, ...res.cleared]);
  if (gone.size > 0) {
    removeMarksWhere((m) => m.pageId === pageId && "lineId" in m && gone.has(m.lineId));
  }
  removeLines(pageId, res.removed);
  let flagged = 0;
  for (const m of res.mistakes) {
    if (!markMistake(pageId, m.lineId, m.note)) continue;
    flagged++;
    // Roast mode is opt-in, so its punchline is the one thing said without being asked.
    if (m.roast) {
      addEntry("tutor", m.roast);
      speak(m.roast);
    }
  }
  return flagged;
}

function anchoredCount(pageId: string, kind: "handwriting" | "graph", anchor: string): number {
  let n = 0;
  for (const m of tutorMarks.get().values()) {
    if (m.pageId === pageId && m.kind === kind && m.anchor === anchor) n++;
  }
  return n;
}

/** Next line(s) of a calculation, directly below the anchor line (spec §8.8). O(A). */
function writeHandwriting(afterLineId: string, latex: string, ctx: RenderContext): boolean {
  const anchor = lineBBox(ctx.pageId, afterLineId);
  if (!anchor) {
    console.warn("dropped handwriting for unknown line", afterLineId);
    return false;
  }
  const n = anchoredCount(ctx.pageId, "handwriting", afterLineId);
  const bbox = placeBelow(anchor, n, estimateWidth(latex, anchor[3] - anchor[1]));
  putMark({
    id: `hw-${ctx.pageId}-${afterLineId}-${n}`,
    kind: "handwriting",
    pageId: ctx.pageId,
    bbox,
    latex,
    color: ctx.penColor ?? "#1d1d1d",
    anchor: afterLineId,
  });
  return true;
}

/** Graph size on the page, page units across (height keeps a 4:3 shape in world space). */
const GRAPH_W = 360;

/** Beside the line if it fits on the right, otherwise just below it. O(1). */
export function placeGraph(anchor: BBox, pageAspect = 297 / 210): BBox {
  const h = Math.round((GRAPH_W * 0.75) / pageAspect);
  const gap = 16;
  if (anchor[2] + gap + GRAPH_W <= 1000) {
    const y0 = Math.max(0, Math.min(1000 - h, anchor[1] - Math.round(h / 3)));
    return [anchor[2] + gap, y0, anchor[2] + gap + GRAPH_W, y0 + h];
  }
  const x0 = Math.max(0, Math.min(1000 - GRAPH_W, anchor[0]));
  const y0 = Math.min(1000 - h, anchor[3] + gap);
  return [x0, y0, x0 + GRAPH_W, y0 + h];
}

function drawGraph(nearLineId: string, expr: string, xRange: [number, number] | undefined, ctx: RenderContext): boolean {
  const anchor = lineBBox(ctx.pageId, nearLineId);
  if (!anchor) {
    console.warn("dropped graph for unknown line", nearLineId);
    return false;
  }
  putMark({
    id: `gr-${ctx.pageId}-${nearLineId}-${anchoredCount(ctx.pageId, "graph", nearLineId)}`,
    kind: "graph",
    pageId: ctx.pageId,
    bbox: placeGraph(anchor, ctx.pageAspect),
    expr,
    ...(xRange ? { xRange } : {}),
    anchor: nearLineId,
  });
  return true;
}
