import type { Editor } from "tldraw";
import { createStore } from "@/lib/store";

export interface RegionExport {
  url: string;
  w: number;
  h: number;
  bytes: number;
  bbox: [number, number, number, number];
  pageIndex: number;
}

/** Session UI state shared between the tldraw panels and the surrounding page. */
export const regionMode = createStore(false);
export const lastExport = createStore<RegionExport | null>(null);
export const busy = createStore<string | null>(null);
export const webcamOpen = createStore(false);

export function setLastExport(next: RegionExport | null): void {
  const prev = lastExport.get();
  if (prev) URL.revokeObjectURL(prev.url);
  lastExport.set(next);
}

/** The mounted editor, for UI that lives outside tldraw's component tree. */
export const editorStore = createStore<Editor | null>(null);
