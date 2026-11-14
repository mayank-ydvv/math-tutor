import { speak } from "@/lib/audio/tts";
import { addEntry } from "@/lib/conversation";
import { lineBBox, mergeLines, removeLines } from "@/lib/lines";
import { mistakeMarkId, putMark, removeMarksWhere, tutorMarks } from "@/lib/tutorStore";
import type { CheckResponse, ToolCall } from "./schema";

export interface RenderContext {
  pageId: string;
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
    default:
      // write_handwriting and draw_graph (Phase 4).
      console.info("tool not rendered yet", call.tool);
      return false;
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
