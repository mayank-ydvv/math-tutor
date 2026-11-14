/**
 * Three coordinate spaces:
 *
 * - **page**: 0–1000 on each axis, relative to one notebook page. Everything we store
 *   (strokes, OCR bboxes, annotations) uses this space so it lines up on any device.
 * - **world**: tldraw's infinite canvas space (tldraw calls this "page space"; we say
 *   "world" to avoid the clash). Notebook pages are rectangles placed in world space.
 * - **screen**: CSS pixels in the browser window (clientX / clientY).
 *
 * tldraw's camera maps world → screen as `screen = (world + camera) * zoom + container`.
 */

export const PAGE_UNITS = 1000;
const EPS = 1e-6;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** [x0, y0, x1, y1] in page coords, as in the API contracts and the `ocr_lines.bbox` column. */
export type BBox = [number, number, number, number];

export interface Camera {
  x: number;
  y: number;
  /** zoom */
  z: number;
}

export interface Viewport {
  camera: Camera;
  /** Top-left of the canvas container on screen (CSS px). */
  container: Point;
  /** The notebook page's rectangle in world space. */
  page: Rect;
}

// All functions below are O(1).

export function pageToWorld(px: number, py: number, page: Rect): Point {
  return { x: page.x + (px / PAGE_UNITS) * page.w, y: page.y + (py / PAGE_UNITS) * page.h };
}

export function worldToPage(wx: number, wy: number, page: Rect): Point {
  return { x: ((wx - page.x) / page.w) * PAGE_UNITS, y: ((wy - page.y) / page.h) * PAGE_UNITS };
}

export function worldToScreen(wx: number, wy: number, { camera, container }: Viewport): Point {
  return {
    x: (wx + camera.x) * camera.z + container.x,
    y: (wy + camera.y) * camera.z + container.y,
  };
}

export function screenToWorld(sx: number, sy: number, { camera, container }: Viewport): Point {
  return {
    x: (sx - container.x) / camera.z - camera.x,
    y: (sy - container.y) / camera.z - camera.y,
  };
}

/** Screen pixel → page coords (0–1000). */
export function toPage(x: number, y: number, viewport: Viewport): Point {
  const w = screenToWorld(x, y, viewport);
  return worldToPage(w.x, w.y, viewport.page);
}

/** Page coords (0–1000) → screen pixel. */
export function toScreen(px: number, py: number, viewport: Viewport): Point {
  const w = pageToWorld(px, py, viewport.page);
  return worldToScreen(w.x, w.y, viewport);
}

export function bboxToWorldRect([x0, y0, x1, y1]: BBox, page: Rect): Rect {
  const a = pageToWorld(x0, y0, page);
  const b = pageToWorld(x1, y1, page);
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

/** World rect → page bbox, rounded outward to whole units and clamped to the page. */
export function worldRectToBBox(r: Rect, page: Rect): BBox {
  const a = worldToPage(r.x, r.y, page);
  const b = worldToPage(r.x + r.w, r.y + r.h, page);
  const clamp = (v: number) => Math.min(PAGE_UNITS, Math.max(0, v));
  // EPS absorbs float error (199.99999 must floor to 200, not 199).
  const down = (v: number) => clamp(Math.floor(v + EPS));
  const up = (v: number) => clamp(Math.ceil(v - EPS));
  return [down(a.x), down(a.y), up(b.x), up(b.y)];
}
