"use client";

import { useRef, useState } from "react";
import { importPhoto } from "@/components/Canvas/importers";
import { notebookPages } from "@/components/Canvas/notebook";
import { editorStore } from "@/components/Canvas/sessionState";
import { useStore } from "@/lib/store";

/** Phone: photographing paper homework is the main flow, so a fresh notebook offers it first. */
export function PhoneStart() {
  const pages = useStore(notebookPages);
  const editor = useStore(editorStore);
  const input = useRef<HTMLInputElement>(null);
  const [dismissed, setDismissed] = useState(false);
  // Only an untouched notebook: one blank page and nothing written on it yet.
  const fresh =
    pages.length === 1 && pages[0]?.kind === "blank" && (editor?.getCurrentPageShapes().length ?? 0) <= 1;
  if (dismissed || !fresh || !editor) return null;

  return (
    <div className="phone-start" role="dialog" aria-label="Start with a photo">
      <h2>Photograph your homework</h2>
      <p>Snap your page and your working. Ask out loud and the help lands on the photo.</p>
      <button type="button" className="btn-primary" onClick={() => input.current?.click()}>
        Take a photo
      </button>
      <button type="button" className="btn-ghost" onClick={() => setDismissed(true)}>
        Write on a blank page
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void importPhoto(editor, f).then(() => setDismissed(true));
        }}
      />
    </div>
  );
}
