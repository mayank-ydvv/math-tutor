"use client";

import { useEffect, useRef } from "react";
import { speaking } from "@/lib/audio/tts";
import { status, statusMessage } from "@/lib/conversation";
import { useStore } from "@/lib/store";
import { TutorSession } from "./tutorSession";

const LABEL: Record<string, string> = {
  idle: "Hold to ask",
  listening: "Listening…",
  transcribing: "Got it…",
  thinking: "Thinking…",
  speaking: "Speaking",
  error: "Hold to ask",
};

/** Hold to talk. The press is also the user gesture iOS needs to open the mic. */
export function PushToTalk({ sessionId }: { sessionId: string }) {
  const session = useRef<TutorSession | null>(null);
  const s = useStore(status);
  const talking = useStore(speaking);
  const message = useStore(statusMessage);
  const shown = talking && s === "idle" ? "speaking" : s;

  useEffect(() => {
    const t = new TutorSession(sessionId);
    session.current = t;
    return () => t.dispose();
  }, [sessionId]);

  const start = () => void session.current?.pressStart();
  const end = () => session.current?.pressEnd();

  return (
    <div className="ptt" data-status={shown}>
      {message && (
        <p className="ptt-message" role="alert">
          {message}
        </p>
      )}
      <button
        type="button"
        className="ptt-button"
        aria-label={LABEL[shown]}
        aria-pressed={s === "listening"}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start();
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            start();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") end();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
          <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <span className="ptt-label" aria-live="polite">
        {LABEL[shown]}
      </span>
    </div>
  );
}
