"use client";

import { MathInput } from "@/components/MathInput/MathInput";
import { AskBox } from "./AskBox";
import { Conversation } from "./Conversation";

/** Laptop: the right-hand panel with the transcript, replies and typed input. */
export function TutorPanel() {
  return (
    <aside className="tutor-panel" aria-label="Tutor">
      <header>
        <h2>Tutor</h2>
      </header>
      <Conversation />
      <footer>
        <MathInput />
        <AskBox />
      </footer>
    </aside>
  );
}
