"use client";

import dynamic from "next/dynamic";

// tldraw touches window/IndexedDB on import, so the canvas only renders in the browser.
const NotebookCanvas = dynamic(() => import("./NotebookCanvas"), {
  ssr: false,
  loading: () => <p className="canvas-loading">Opening notebook…</p>,
});

export function SessionView({ sessionId, debug }: { sessionId: string; debug: boolean }) {
  return <NotebookCanvas sessionId={sessionId} debug={debug} />;
}
