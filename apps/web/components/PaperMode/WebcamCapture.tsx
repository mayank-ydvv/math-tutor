"use client";

import { useEffect, useRef, useState } from "react";
import { importPhoto } from "@/components/Canvas/importers";
import { editorStore, webcamOpen } from "@/components/Canvas/sessionState";
import { encodeWebp } from "@/lib/image";
import { useStore } from "@/lib/store";

/** Laptop paper mode: hold the notebook up to the webcam and capture it as a page. */
export function WebcamCapture() {
  const open = useStore(webcamOpen);
  const editor = useStore(editorStore);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch(() => setError("Camera unavailable. Check the browser's camera permission."));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      setError(null);
    };
  }, [open]);

  if (!open) return null;

  const capture = async () => {
    const v = video.current;
    if (!v || !editor || v.videoWidth === 0) return;
    const img = await encodeWebp(v, { w: v.videoWidth, h: v.videoHeight });
    webcamOpen.set(false);
    await importPhoto(editor, img);
  };

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal aria-label="Capture notebook page">
      <div className="sheet">
        {error ? <p role="alert">{error}</p> : <video ref={video} autoPlay playsInline muted className="webcam" />}
        <div className="sheet-actions">
          <button type="button" className="btn-ghost" onClick={() => webcamOpen.set(false)}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={!!error} onClick={() => void capture()}>
            Capture page
          </button>
        </div>
      </div>
    </div>
  );
}
