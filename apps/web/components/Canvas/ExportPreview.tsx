"use client";

import { useStore } from "@/lib/store";
import { busy, lastExport, setLastExport } from "./sessionState";

export function ExportPreview() {
  const exp = useStore(lastExport);
  if (!exp) return null;
  return (
    <aside className="export-preview" aria-label="Exported region">
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL */}
      <img src={exp.url} alt="Exported region" width={exp.w} height={exp.h} />
      <p>
        Page {exp.pageIndex + 1} · bbox [{exp.bbox.join(", ")}] · {exp.w}×{exp.h}px ·{" "}
        {(exp.bytes / 1024).toFixed(1)} KB WebP
      </p>
      <div className="sheet-actions">
        <a className="btn-ghost" href={exp.url} download="region.webp">
          Download
        </a>
        <button type="button" className="btn-ghost" onClick={() => setLastExport(null)}>
          Close
        </button>
      </div>
    </aside>
  );
}

export function BusyToast() {
  const label = useStore(busy);
  if (!label) return null;
  return (
    <p className="busy-toast" role="status">
      {label}
    </p>
  );
}
