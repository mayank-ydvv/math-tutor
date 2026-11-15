"use client";

import { useCallback } from "react";
import { Tldraw, type Editor, type TLComponents } from "tldraw";
import "tldraw/tldraw.css";
import { VoiceControls } from "@/components/MicStatus/VoiceControls";
import { WebcamCapture } from "@/components/PaperMode/WebcamCapture";
import { PhoneStart } from "@/components/PaperMode/PhoneStart";
import { OfflineBanner } from "@/components/Status/OfflineBanner";
import { BottomSheet } from "@/components/TutorPanel/BottomSheet";
import { TutorFeed } from "@/components/TutorPanel/TutorFeed";
import { TutorPanel } from "@/components/TutorPanel/TutorPanel";
import { useLayout } from "@/lib/layout";
import { playMistakeChime } from "@/lib/audio/chime";
import { renderPdf } from "@/lib/pdf";
import { useStore } from "@/lib/store";
import { pageLines } from "@/lib/lines";
import { hydrateSettings } from "@/lib/settings";
import { waitForAuth } from "@/lib/sync/auth";
import { SessionSync } from "@/lib/sync/sessionSync";
import { isUuid, supabase } from "@/lib/sync/supabase";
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
      editor.setCurrentTool("draw");

      // Signed in with sync on: pull this session from other devices first, so a session
      // that already has pages doesn't also get a fresh blank one.
      let sync: SessionSync | null = null;
      let disposed = false;
      void (async () => {
        const sb = supabase();
        const user = await waitForAuth();
        if (sb && user && isUuid(sessionId) && !disposed) {
          sync = new SessionSync(sb, editor, sessionId, user, debug);
          await sync.start();
        }
        if (!disposed) await ensureFirstPage(editor, sessionId);
      })();

      const offPalm = attachPalmRejection(editor.getContainer(), () =>
        editor.updateInstanceState({ isPenMode: true }),
      );

      // Pen idle → only the changed regions go to /check (`?debug=1` outlines them).
      const checks = new CheckScheduler(editor, { sessionId, debug, onFlag: () => playMistakeChime() });
      const offInk = watchInk(editor, (pageId, bbox) => checks.markDirty(pageId, bbox), checks.poke);
      window.addEventListener("online", checks.retryPending);

      return () => {
        disposed = true;
        sync?.dispose();
        offInk();
        window.removeEventListener("online", checks.retryPending);
        checks.dispose();
        offPalm();
        editorStore.set(null);
      };
    },
    [sessionId, debug],
  );

  const layout = useLayout();
  return (
    <div className="session" data-layout={layout}>
      <div className="canvas-area">
        <Tldraw persistenceKey={`notebook-${sessionId}`} components={components} onMount={onMount} />
        <ExportPreview />
        <BusyToast />
        <OfflineBanner />
        {layout === "tablet" && <TutorFeed />}
        {layout === "phone" && <PhoneStart />}
        <VoiceControls sessionId={sessionId} />
      </div>
      {layout === "laptop" && <TutorPanel />}
      {layout === "phone" && <BottomSheet />}
      <WebcamCapture />
    </div>
  );
}
