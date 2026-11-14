"use client";

import { useState } from "react";
import { conversation } from "@/lib/conversation";
import { useStore } from "@/lib/store";
import { AskBox } from "./AskBox";
import { Conversation } from "./Conversation";

/** Phone: replies slide up from the bottom. Collapsed, it shows the latest reply. */
export function BottomSheet() {
  const [open, setOpen] = useState(false);
  const last = useStore(conversation).findLast((e) => e.role === "tutor");
  return (
    <section className="bottom-sheet" data-open={open} aria-label="Tutor replies">
      <button type="button" className="sheet-handle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grabber" aria-hidden />
        <span className="sheet-peek">{last ? last.text : "Tutor replies show up here"}</span>
      </button>
      {open && (
        <div className="sheet-body">
          <Conversation />
          <AskBox />
        </div>
      )}
    </section>
  );
}
