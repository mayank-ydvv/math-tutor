"use client";

import { useEffect, useRef } from "react";
import { conversation } from "@/lib/conversation";
import { useStore } from "@/lib/store";

/** The whole conversation, newest at the bottom (laptop panel, phone sheet). */
export function Conversation() {
  const entries = useStore(conversation);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries.length]);

  if (entries.length === 0) {
    return (
      <p className="conversation-empty">
        Ask out loud, hold the mic, or type below. Answers show up here and on your page.
      </p>
    );
  }
  return (
    <ol className="conversation" aria-label="Conversation" aria-live="polite">
      {entries.map((e) => (
        <li key={e.id} data-role={e.role}>
          <span className="who">{e.role === "student" ? "You" : "Tutor"}</span>
          {e.text}
        </li>
      ))}
      <li ref={end} aria-hidden className="conversation-end" />
    </ol>
  );
}
