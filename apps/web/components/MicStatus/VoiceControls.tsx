"use client";

import { useEffect, useRef } from "react";
import { listenState, type ListenState } from "@/lib/audio/listener";
import { speaking } from "@/lib/audio/tts";
import { status, statusMessage } from "@/lib/conversation";
import { activeSession } from "@/lib/sessionStore";
import { useStore } from "@/lib/store";
import { TutorSession } from "./tutorSession";

const PTT_LABEL: Record<string, string> = {
  idle: "Hold to ask",
  listening: "Listening…",
  transcribing: "Got it…",
  thinking: "Thinking…",
  speaking: "Speaking",
  error: "Hold to ask",
};

const DOT: Record<ListenState, { label: string; action: string }> = {
  off: { label: "Start listening", action: "Start always-on listening" },
  starting: { label: "Starting…", action: "Starting the microphone" },
  listening: { label: "Listening", action: "Stop listening" },
  hearing: { label: "Hearing you", action: "Stop listening" },
  paused: { label: "Paused · tap to resume", action: "Resume listening" },
  error: { label: "Mic unavailable · retry", action: "Try starting the microphone again" },
};

/** The mic dot (always-on listening) and the hold-to-talk button (fallback). */
export function VoiceControls({ sessionId }: { sessionId: string }) {
  const session = useRef<TutorSession | null>(null);
  const s = useStore(status);
  const talking = useStore(speaking);
  const message = useStore(statusMessage);
  const listen = useStore(listenState);
  const shown = talking && s === "idle" ? "speaking" : s;

  useEffect(() => {
    const t = new TutorSession(sessionId);
    session.current = t;
    activeSession.set(t);
    return () => {
      activeSession.set(null);
      t.dispose();
    };
  }, [sessionId]);

  const start = () => void session.current?.pressStart();
  const end = () => session.current?.pressEnd();
  const toggleListening = () => {
    const t = session.current;
    if (!t) return;
    if (listen === "listening" || listen === "hearing") void t.stopListening();
    else if (listen === "paused") void t.resumeListening();
    else if (listen !== "starting") void t.startListening();
  };

  return (
    <div className="voice" data-status={shown}>
      {message && (
        <p className="ptt-message" role="alert">
          {message}
        </p>
      )}
      <button
        type="button"
        className="mic-dot"
        data-listen={listen}
        onClick={toggleListening}
        aria-label={DOT[listen].action}
        aria-pressed={listen === "listening" || listen === "hearing"}
      >
        <span className="mic-dot-light" aria-hidden />
        <span aria-live="polite">{DOT[listen].label}</span>
      </button>
      <button
        type="button"
        className="ptt-button"
        aria-label={PTT_LABEL[shown]}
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
        {PTT_LABEL[shown]}
      </span>
    </div>
  );
}
