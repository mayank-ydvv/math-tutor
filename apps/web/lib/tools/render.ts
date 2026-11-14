import { speak } from "@/lib/audio/tts";
import { addEntry } from "@/lib/conversation";
import { lineBBox } from "@/lib/lines";
import { putMark, tutorMarks } from "@/lib/tutorStore";
import type { ToolCall } from "./schema";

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
    default:
      // mark_mistake (Phase 3), write_handwriting and draw_graph (Phase 4).
      console.info("tool not rendered yet", call.tool);
      return false;
  }
}
