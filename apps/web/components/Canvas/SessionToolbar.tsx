"use client";

import { useRef } from "react";
import { useEditor } from "tldraw";
import { useStore } from "@/lib/store";
import { tutorLayerVisible } from "@/lib/tutorStore";
import { addBlankPage, importPdf, importPhoto } from "./importers";
import { busy, regionMode, webcamOpen } from "./sessionState";

function hasWebcam(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

/** Session actions, mounted in tldraw's `TopPanel` slot. */
export function SessionToolbar() {
  const editor = useEditor();
  const pdfInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const region = useStore(regionMode);
  const tutorVisible = useStore(tutorLayerVisible);
  const working = useStore(busy) !== null;

  const onFile = (e: React.ChangeEvent<HTMLInputElement>, run: (f: File) => Promise<void>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (file) run(file).catch((err: unknown) => console.error(err));
  };

  return (
    <div className="session-toolbar" role="toolbar" aria-label="Notebook">
      <button type="button" disabled={working} onClick={() => pdfInput.current?.click()}>
        PDF
      </button>
      <button type="button" disabled={working} onClick={() => photoInput.current?.click()}>
        Photo
      </button>
      {hasWebcam() && (
        <button type="button" disabled={working} onClick={() => webcamOpen.set(true)}>
          Webcam
        </button>
      )}
      <button type="button" disabled={working} onClick={() => void addBlankPage(editor)}>
        + Page
      </button>
      <button type="button" aria-pressed={region} onClick={() => regionMode.set(!region)}>
        Region
      </button>
      <button type="button" aria-pressed={tutorVisible} onClick={() => tutorLayerVisible.set(!tutorVisible)}>
        Tutor
      </button>
      <input
        ref={pdfInput}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => onFile(e, (f) => importPdf(editor, f))}
      />
      {/* No `capture` attribute: phones then offer both the camera and the photo library. */}
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => onFile(e, (f) => importPhoto(editor, f))}
      />
    </div>
  );
}
