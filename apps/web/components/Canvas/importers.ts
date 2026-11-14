import type { Editor } from "tldraw";
import { compressImageFile, type EncodedImage } from "@/lib/image";
import type { NotebookPage } from "@/lib/pages";
import { renderPdf } from "@/lib/pdf";
import { addPage, blankPageImage, dropUntouchedStarterPage, notebookPages } from "./notebook";
import { busy } from "./sessionState";

/** Fit the page's width to the viewport and show its top. */
export function zoomToPage(editor: Editor, page: NotebookPage): void {
  const vp = editor.getViewportScreenBounds();
  const { x, y, w, h } = page.rect;
  const visibleH = Math.min(h, (w * vp.h) / vp.w);
  editor.zoomToBounds({ x, y, w, h: visibleH }, { inset: 16, animation: { duration: 200 } });
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  busy.set(label);
  try {
    return await fn();
  } finally {
    busy.set(null);
  }
}

/** Each PDF page becomes a locked background page. The first one is shown as soon as it's ready. */
export function importPdf(editor: Editor, file: File): Promise<void> {
  return withBusy("Importing PDF…", async () => {
    let first = true;
    for await (const rendered of renderPdf(file)) {
      busy.set(`Importing page ${rendered.pageNumber}…`);
      if (first) dropUntouchedStarterPage(editor);
      const page = await addPage(editor, rendered, "pdf");
      if (first) zoomToPage(editor, page);
      first = false;
    }
  });
}

/** Paper mode: a photo of a notebook page becomes a page. */
export function importPhoto(editor: Editor, source: Blob | EncodedImage): Promise<void> {
  return withBusy("Adding photo…", async () => {
    const img = source instanceof Blob ? await compressImageFile(source) : source;
    dropUntouchedStarterPage(editor);
    zoomToPage(editor, await addPage(editor, img, "photo"));
  });
}

export function addBlankPage(editor: Editor): Promise<void> {
  return withBusy("Adding page…", async () => {
    zoomToPage(editor, await addPage(editor, await blankPageImage(), "blank"));
  });
}

const initialising = new Set<string>();

/** A new session starts with one blank page. Guarded so a double mount can't add two. */
export async function ensureFirstPage(editor: Editor, sessionId: string): Promise<void> {
  if (notebookPages.get().length > 0 || initialising.has(sessionId)) return;
  initialising.add(sessionId);
  try {
    const page = await addPage(editor, await blankPageImage(), "blank");
    zoomToPage(editor, page);
  } finally {
    initialising.delete(sessionId);
  }
}
