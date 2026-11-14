"use client";

import { conversation } from "@/lib/conversation";
import { useStore } from "@/lib/store";

/** The last few lines of the conversation. Phase 6 turns this into a side panel / bottom sheet. */
export function TutorFeed() {
  const entries = useStore(conversation).slice(-4);
  if (entries.length === 0) return null;
  return (
    <ol className="tutor-feed" aria-label="Conversation" aria-live="polite">
      {entries.map((e) => (
        <li key={e.id} data-role={e.role}>
          {e.text}
        </li>
      ))}
    </ol>
  );
}
