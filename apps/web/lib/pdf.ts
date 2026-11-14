import { MAX_EDGE, encodeWebp, type EncodedImage } from "./image";

export interface RenderedPage extends EncodedImage {
  pageNumber: number;
}

/**
 * Render each PDF page to a WebP (long edge ≤ 1600 px), yielding pages as they finish
 * so the first page appears before the rest are done. O(total output pixels).
 * pdf.js is loaded on demand so it stays out of the main bundle.
 */
export async function* renderPdf(file: Blob): AsyncGenerator<RenderedPage> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = MAX_EDGE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const encoded = await encodeWebp(canvas, { w: canvas.width, h: canvas.height });
      page.cleanup();
      yield { ...encoded, pageNumber: n };
    }
  } finally {
    await task.destroy();
  }
}
