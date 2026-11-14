"use client";

import { useState } from "react";
import { activeSession } from "@/lib/sessionStore";
import { useStore } from "@/lib/store";

/** Type a question instead of saying it (laptops, quiet rooms). */
export function AskBox() {
  const session = useStore(activeSession);
  const [text, setText] = useState("");
  return (
    <form
      className="ask-box"
      onSubmit={(e) => {
        e.preventDefault();
        session?.askTyped(text);
        setText("");
      }}
    >
      <label htmlFor="ask-input" className="visually-hidden">
        Ask the tutor
      </label>
      <input
        id="ask-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Ask the tutor…"
        autoComplete="off"
        enterKeyHint="send"
      />
      <button type="submit" disabled={!text.trim() || !session}>
        Ask
      </button>
    </form>
  );
}
