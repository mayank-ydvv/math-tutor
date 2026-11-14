"use client";

import { useCallback } from "react";
import { Tldraw, type Editor, type TLComponents } from "tldraw";
import "tldraw/tldraw.css";
import { VoiceControls } from "@/components/MicStatus/VoiceControls";
import { WebcamCapture } from "@/components/PaperMode/WebcamCapture";
import { TutorFeed } from "@/components/TutorPanel/TutorFeed";
import { playMistakeChime } from "@/lib/audio/chime";
import { renderPdf } from "@/lib/pdf";
import { useStore } from "@/lib/store";
import { pageLines } from "@/lib/lines";
import { hydrateSettings } from "@/lib/settings";
import { tutorMarks } from "@/lib/tutorStore";
import { CheckScheduler } from "./checkScheduler";
import { BusyToast, ExportPreview } from "./ExportPreview";
import { ensureFirstPage } from "./importers";
import { watchInk } from "./inkWatcher";
import { loadPages, notebookPages } from "./notebook";
import { attachPalmRejection } from "./palmRejection";
import { RegionSelect } from "./RegionSelect";
import { editorStore, regionMode } from "./sessionState";
import { SessionToolbar } from "./SessionToolbar";
import { TutorLayer } from "./TutorLayer";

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
      hydrateSettings();
      tutorMarks.set(new Map());
      pageLines.set(new Map());
      if (debug) Object.assign(window, { __tutor: { editor, notebookPages, tutorMarks, pageLines, renderPdf } });
      loadPages(editor);
      void ensureFirstPage(editor, sessionId);
      editor.setCurrentTool("draw");

      const offPalm = attachPalmRejection(editor.getContainer(), () =>
        editor.updateInstanceState({ isPenMode: true }),
      );

      // Pen idle → only the changed regions go to /check (`?debug=1` outlines them).
      const checks = new CheckScheduler(editor, { sessionId, debug, onFlag: () => playMistakeChime() });
      const offInk = watchInk(editor, (pageId, bbox) => checks.markDirty(pageId, bbox), checks.poke);

      return () => {
        offInk();
        checks.dispose();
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
      <VoiceControls sessionId={sessionId} />
    </div>
  );
}
