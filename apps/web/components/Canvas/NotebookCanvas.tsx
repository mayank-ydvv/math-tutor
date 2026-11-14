"use client";

import { useCallback } from "react";
import { Tldraw, type Editor, type TLComponents } from "tldraw";
import "tldraw/tldraw.css";
import { PushToTalk } from "@/components/MicStatus/PushToTalk";
import { WebcamCapture } from "@/components/PaperMode/WebcamCapture";
import { TutorFeed } from "@/components/TutorPanel/TutorFeed";
import { DirtyRegions } from "@/lib/dirtyRegion";
import { createIdleTrigger } from "@/lib/idle";
import { renderPdf } from "@/lib/pdf";
import { useStore } from "@/lib/store";
import { pageLines } from "@/lib/lines";
import { flashMark, tutorMarks } from "@/lib/tutorStore";
import { BusyToast, ExportPreview } from "./ExportPreview";
import { ensureFirstPage } from "./importers";
import { watchInk } from "./inkWatcher";
import { loadPages, notebookPages } from "./notebook";
import { attachPalmRejection } from "./palmRejection";
import { RegionSelect } from "./RegionSelect";
import { editorStore, regionMode } from "./sessionState";
import { SessionToolbar } from "./SessionToolbar";
import { TutorLayer } from "./TutorLayer";

/** Padding around a dirty region before it is exported for checking (spec §8.2), page units. */
const CHECK_PADDING = 16;

function RegionOverlay() {
  return useStore(regionMode) ? <RegionSelect /> : null;
}

const components: TLComponents = {
  OnTheCanvas: TutorLayer,
  InFrontOfTheCanvas: RegionOverlay,
  TopPanel: SessionToolbar,
};

export default function NotebookCanvas({ sessionId, debug }: { sessionId: string; debug: boolean }) {
  const onMount = useCallback(
    (editor: Editor) => {
      editorStore.set(editor);
      tutorMarks.set(new Map());
      pageLines.set(new Map());
      if (debug) Object.assign(window, { __tutor: { editor, notebookPages, tutorMarks, pageLines, renderPdf } });
      loadPages(editor);
      void ensureFirstPage(editor, sessionId);
      editor.setCurrentTool("draw");

      const offPalm = attachPalmRejection(editor.getContainer(), () =>
        editor.updateInstanceState({ isPenMode: true }),
      );

      // Pen idle → changed regions. Phase 3 sends these to /check; for now `?debug=1` outlines them.
      const dirty = new DirtyRegions();
      const idle = createIdleTrigger(() => {
        for (const pageId of dirty.pageIds()) {
          const bbox = dirty.take(pageId, CHECK_PADDING);
          if (bbox && debug) flashMark({ id: `dirty-${pageId}-${Date.now()}`, kind: "region", pageId, bbox });
        }
      });
      const offInk = watchInk(editor, (pageId, bbox) => dirty.addBox(pageId, bbox), idle.poke);

      return () => {
        offInk();
        idle.cancel();
        offPalm();
        editorStore.set(null);
      };
    },
    [sessionId, debug],
  );

  return (
    <div className="canvas-root">
      <Tldraw persistenceKey={`notebook-${sessionId}`} components={components} onMount={onMount} />
      <ExportPreview />
      <BusyToast />
      <WebcamCapture />
      <TutorFeed />
      <PushToTalk sessionId={sessionId} />
    </div>
  );
}
