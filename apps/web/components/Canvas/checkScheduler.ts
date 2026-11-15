import type { Editor } from "tldraw";
import { check } from "@/lib/api";
import { bboxToWorldRect, type BBox } from "@/lib/coords";
import { DirtyRegions } from "@/lib/dirtyRegion";
import { createIdleTrigger, type IdleTrigger } from "@/lib/idle";
import { blobToBase64 } from "@/lib/image";
import { settings } from "@/lib/settings";
import { applyCheckResult } from "@/lib/tools/render";
import { flashMark } from "@/lib/tutorStore";
import { exportRegion, notebookPages } from "./notebook";

/** Padding around a dirty region before export (spec §8.2), page units. */
export const CHECK_PADDING = 16;

/**
 * Pen idle ≥ 2 s → for each page with new ink, export only the changed region and send
 * it to /check. One check per page at a time; ink that arrives meanwhile is checked next.
 * Work per idle is O(changed region), never O(page).
 */
export class CheckScheduler {
  private readonly dirty = new DirtyRegions();
  private readonly idle: IdleTrigger;
  private readonly busy = new Set<string>();
  private disposed = false;

  constructor(
    private readonly editor: Editor,
    private readonly opts: { sessionId: string; debug: boolean; onFlag?: (count: number) => void },
  ) {
    this.idle = createIdleTrigger(() => void this.flush());
  }

  /** New or erased ink on a page. O(1). */
  markDirty(pageId: string, bbox: BBox): void {
    this.dirty.addBox(pageId, bbox);
  }

  /** Any pen activity restarts the 2 s countdown. O(1). */
  poke = (): void => this.idle.poke();

  /** Back online: retry regions that failed while offline. */
  retryPending = (): void => {
    if (!this.dirty.isEmpty()) void this.flush();
  };

  private async flush(): Promise<void> {
    await Promise.all(this.dirty.pageIds().filter((id) => !this.busy.has(id)).map((id) => this.checkPage(id)));
  }

  private async checkPage(pageId: string): Promise<void> {
    const bbox = this.dirty.take(pageId, CHECK_PADDING);
    const page = notebookPages.get().find((p) => p.id === pageId);
    if (!bbox || !page) return;
    if (this.opts.debug) flashMark({ id: `dirty-${pageId}-${Date.now()}`, kind: "region", pageId, bbox });
    this.busy.add(pageId);
    try {
      const img = await exportRegion(this.editor, bboxToWorldRect(bbox, page.rect));
      const res = await check({
        pageId,
        region: await blobToBase64(img.blob),
        bbox,
        sessionId: this.opts.sessionId,
        roastLevel: settings.get().roastLevel,
      });
      if (this.disposed) return;
      const flagged = applyCheckResult(pageId, res);
      if (flagged > 0) this.opts.onFlag?.(flagged);
    } catch (e) {
      // Offline or provider down: keep the region so the next pause retries it.
      this.dirty.addBox(pageId, bbox);
      console.warn("check failed", e);
    } finally {
      this.busy.delete(pageId);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.idle.cancel();
  }
}
