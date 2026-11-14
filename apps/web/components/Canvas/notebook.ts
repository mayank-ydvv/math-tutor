import {
  AssetRecordType,
  Box,
  createShapeId,
  type Editor,
  type TLImageAsset,
  type TLImageShape,
} from "tldraw";
import type { Rect } from "@/lib/coords";
import { MAX_EDGE, WEBP_QUALITY, encodeWebp, type EncodedImage } from "@/lib/image";
import { A4_ASPECT, PAGE_WIDTH, nextPageRect, pageAt, type NotebookPage, type PageKind } from "@/lib/pages";
import { createStore } from "@/lib/store";

/** Sorted (top to bottom) notebook pages of the open session. */
export const notebookPages = createStore<readonly NotebookPage[]>([]);

/** Sync listens here for pages made on this device (not ones that arrived from another). */
export const pageHooks: {
  onAdded?: (page: NotebookPage, image: EncodedImage) => void;
  onRemoved?: (pageId: string) => void;
} = {};

interface PageMeta {
  notebookPage: true;
  pageId: string;
  index: number;
  kind: PageKind;
  [key: string]: string | number | boolean;
}

function isPageMeta(meta: unknown): meta is PageMeta {
  return typeof meta === "object" && meta !== null && (meta as PageMeta).notebookPage === true;
}

/** Rebuild the page list from the document (pages are locked image shapes). O(S); on mount only. */
export function loadPages(editor: Editor): NotebookPage[] {
  const pages: NotebookPage[] = [];
  for (const shape of editor.getCurrentPageShapes()) {
    if (shape.type !== "image" || !isPageMeta(shape.meta)) continue;
    const { w, h } = (shape as TLImageShape).props;
    pages.push({
      id: shape.meta.pageId,
      index: shape.meta.index,
      kind: shape.meta.kind,
      rect: { x: shape.x, y: shape.y, w, h },
    });
  }
  pages.sort((a, b) => a.index - b.index);
  notebookPages.set(pages);
  return pages;
}

/**
 * Append a page whose background is `image`, as a locked image shape at the back.
 * O(1) shapes created; the asset goes to the store's asset storage (IndexedDB locally).
 */
export async function addPage(
  editor: Editor,
  image: EncodedImage,
  kind: PageKind,
  opts: { id?: string; remote?: boolean } = {},
): Promise<NotebookPage> {
  const pages = notebookPages.get();
  const rect = nextPageRect(pages, image.h / image.w);
  const page: NotebookPage = { id: opts.id ?? crypto.randomUUID(), index: pages.length, kind, rect };

  const assetId = AssetRecordType.createId();
  const draft: TLImageAsset = {
    id: assetId,
    typeName: "asset",
    type: "image",
    meta: {},
    props: {
      name: `page-${page.index + 1}.webp`,
      src: null,
      w: image.w,
      h: image.h,
      mimeType: "image/webp",
      isAnimated: false,
    },
  };
  const file = new File([image.blob], draft.props.name, { type: "image/webp" });
  const { src } = await editor.uploadAsset(draft, file);

  const meta: PageMeta = { notebookPage: true, pageId: page.id, index: page.index, kind };
  const shapeId = createShapeId();
  // Not undoable: undo should remove the student's ink, not the homework underneath it.
  editor.run(
    () => {
      editor.createAssets([{ ...draft, props: { ...draft.props, src } }]);
      editor.createShape<TLImageShape>({
        id: shapeId,
        type: "image",
        x: rect.x,
        y: rect.y,
        isLocked: true,
        meta,
        props: { assetId, w: rect.w, h: rect.h },
      });
      editor.sendToBack([shapeId]);
    },
    { history: "ignore", ignoreShapeLock: true },
  );

  notebookPages.set([...pages, page]);
  if (!opts.remote) pageHooks.onAdded?.(page, image);
  return page;
}

/** A plain ruled sheet for blank pages. */
export async function blankPageImage(): Promise<EncodedImage> {
  const w = PAGE_WIDTH;
  const h = Math.round(PAGE_WIDTH * A4_ASPECT);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#dbe4f0";
  ctx.lineWidth = 1.5;
  for (let y = 120; y < h - 40; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = "#f2b8b2";
  ctx.beginPath();
  ctx.moveTo(90, 0);
  ctx.lineTo(90, h);
  ctx.stroke();
  return encodeWebp(canvas, { w, h }, Math.max(w, h));
}

/**
 * Export a world-space rectangle (background + ink) as WebP, long edge ≤ 1600 px.
 * O(shapes in the region), via tldraw's spatial index.
 */
export async function exportRegion(editor: Editor, r: Rect): Promise<EncodedImage> {
  const bounds = new Box(r.x, r.y, r.w, r.h);
  const ids = [...editor.getShapeIdsInsideBounds(bounds)];
  const pixelRatio = Math.min(2, MAX_EDGE / Math.max(r.w, r.h));
  const { blob } = await editor.toImage(ids, {
    bounds,
    format: "webp",
    quality: WEBP_QUALITY,
    padding: 0,
    background: true,
    darkMode: false,
    pixelRatio,
  });
  // toImage reports logical size; read the real pixel size from the encoded image.
  const bitmap = await createImageBitmap(blob);
  const size = { w: bitmap.width, h: bitmap.height };
  bitmap.close();
  return { blob, ...size };
}

/**
 * If the notebook is just the starter blank page with nothing on it, remove it so an
 * imported PDF or photo becomes page 1. O(S) once per import.
 */
export function dropUntouchedStarterPage(editor: Editor): void {
  const pages = notebookPages.get();
  const shapes = editor.getCurrentPageShapes();
  if (pages.length !== 1 || pages[0]?.kind !== "blank" || shapes.length !== 1) return;
  const [shape] = shapes;
  if (!shape) return;
  const assetId = shape.type === "image" ? (shape as TLImageShape).props.assetId : null;
  editor.run(
    () => {
      editor.deleteShapes([shape.id]);
      if (assetId) editor.deleteAssets([assetId]);
    },
    { history: "ignore", ignoreShapeLock: true },
  );
  notebookPages.set([]);
  pageHooks.onRemoved?.(pages[0].id);
}

/** The page under the middle of the viewport (O(log P)), else the nearest one. */
export function currentPage(editor: Editor): NotebookPage | null {
  const pages = notebookPages.get();
  if (pages.length === 0) return null;
  const c = editor.getViewportPageBounds().center;
  const hit = pageAt(pages, pages[0]!.rect.x + 1, c.y);
  if (hit) return hit;
  // In a gap or past the ends (rare): pick the nearest page vertically, O(P).
  return pages.reduce((best, p) => {
    const d = (q: NotebookPage) => Math.min(Math.abs(c.y - q.rect.y), Math.abs(c.y - (q.rect.y + q.rect.h)));
    return d(p) < d(best) ? p : best;
  });
}

/** Shapes that are the student's work (not page backgrounds) inside a page. O(shapes in page). */
function studentShapesIn(editor: Editor, rect: Rect) {
  const ids = editor.getShapeIdsInsideBounds(new Box(rect.x, rect.y, rect.w, rect.h));
  return [...ids].map((id) => editor.getShape(id)).filter((s) => s && !isPageMeta(s.meta));
}

/**
 * Put typed math on the page as the student's own line: an SVG image just below their
 * lowest work (or at the first ruled line), left of the margin like handwriting.
 */
export function addTypedLine(editor: Editor, page: NotebookPage, src: string, w: number, h: number, latex: string): void {
  let bottom = page.rect.y + 100;
  for (const s of studentShapesIn(editor, page.rect)) {
    const b = s ? editor.getShapePageBounds(s) : undefined;
    if (b && b.maxY > bottom) bottom = b.maxY;
  }
  const y = Math.min(bottom + h * 0.4, page.rect.y + page.rect.h - h);
  const assetId = AssetRecordType.createId();
  const asset: TLImageAsset = {
    id: assetId,
    typeName: "asset",
    type: "image",
    meta: {},
    props: { name: "typed-math.svg", src, w, h, mimeType: "image/svg+xml", isAnimated: false },
  };
  editor.run(() => {
    editor.createAssets([asset]);
    editor.createShape<TLImageShape>({
      type: "image",
      x: page.rect.x + 110,
      y,
      meta: { typedMath: true, latex },
      props: { assetId, w, h },
    });
  });
}
