"use client";

import { MathInput } from "@/components/MathInput/MathInput";
import { useStore } from "@/lib/store";
import { syncStatus } from "@/lib/sync/sessionSync";
import { AskBox } from "./AskBox";
import { Conversation } from "./Conversation";

/** Laptop: the right-hand panel with the transcript, replies and typed input. */
const SYNC_LABEL = { off: "On this device only", connecting: "Syncing…", live: "Synced", error: "Sync paused" } as const;

export function TutorPanel() {
  const sync = useStore(syncStatus);
  return (
    <aside className="tutor-panel" aria-label="Tutor">
      <header>
        <h2>Tutor</h2>
        <p className="sync-status" data-sync={sync}>
          {SYNC_LABEL[sync]}
        </p>
      </header>
      <Conversation />
      <footer>
        <MathInput />
        <AskBox />
      </footer>
    </aside>
  );
}
