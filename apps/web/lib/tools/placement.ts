/**
 * Where tutor drawings go on a page, in page coordinates (0–1000 per axis). Pure, so it
 * can be tested without a canvas. The tutor never guesses pixels: everything here starts
 * from a line's OCR bbox.
 */
import type { BBox } from "@/lib/coords";
import type { TutorMark } from "@/lib/tutorStore";

/** Room around a circled line, world units (= page units across, since pages are 1000 wide). */
export const CIRCLE_PAD = 14;
/** Widest a mistake note gets before it wraps, world units. Matches `.tutor-note`. */
export const NOTE_W = 220;
/** Gap between the circle and its note, world units. */
export const NOTE_GAP = 8;
const NOTE_LINE_H = 22.5; // 18 px font × 1.25 line height
const NOTE_CHAR_W = 9.5; // average glyph width of the handwriting-style note font

/** Graph size on the page, page units across (height keeps a 4:3 shape in world space). */
export const GRAPH_W = 360;
const GAP = 16;

/** True when the note fits to the right of its circle; otherwise it sits below. */
export function noteBesideCircle(bbox: BBox): boolean {
  return bbox[2] + NOTE_W < 1000;
}

function overlaps(a: BBox, b: BBox): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * The page area a tutor mark covers, including a mistake's circle and note. The note's
 * height is estimated from its length (it is at most 80 characters). O(1).
 * `pageAspect` is page height / width in world space: page y units = world units / aspect.
 */
export function markFootprint(mark: TutorMark, pageAspect: number): BBox[] {
  if (mark.kind === "region") return []; // a selection overlay, not ink
  if (mark.kind !== "mistake") return [mark.bbox];
  const [x0, y0, x1, y1] = mark.bbox;
  const padY = CIRCLE_PAD / pageAspect;
  const circle: BBox = [x0 - CIRCLE_PAD, y0 - padY, x1 + CIRCLE_PAD, y1 + padY];
  const rows = Math.max(1, Math.ceil((mark.note.length * NOTE_CHAR_W) / NOTE_W));
  const noteH = (rows * NOTE_LINE_H) / pageAspect;
  const note: BBox = noteBesideCircle(mark.bbox)
    ? [circle[2] + NOTE_GAP, y0, circle[2] + NOTE_GAP + NOTE_W, y0 + noteH]
    : [x0, circle[3] + 4 / pageAspect, x0 + NOTE_W, circle[3] + 4 / pageAspect + noteH];
  return [circle, note];
}

/**
 * A graph near its anchor line that covers neither the student's writing nor anything the
 * tutor already put on the page. Tries, in order: beside the line (moving right past
 * whatever is in the way), then below it (moving down past whatever is in the way).
 * If the page is too full for either, falls back to the plain spot beside or below.
 *
 * O(C·N) for N obstacles and C = O(N) candidate spots, so O(N²); N is the lines and
 * marks on one page (tens), so this stays well under a millisecond.
 */
export function placeGraph(anchor: BBox, pageAspect = 297 / 210, obstacles: readonly BBox[] = []): BBox {
  const h = Math.round((GRAPH_W * 0.75) / pageAspect);
  const free = (b: BBox) => b[0] >= 0 && b[2] <= 1000 && b[1] >= 0 && b[3] <= 1000 && !obstacles.some((o) => overlaps(b, o));
  const clampY = (y: number) => Math.max(0, Math.min(1000 - h, y));

  // Beside: start at the line's right edge, or just past an obstacle further right.
  const xs = [anchor[2] + GAP, ...obstacles.map((o) => o[2] + GAP).filter((x) => x > anchor[2] + GAP)].sort((a, b) => a - b);
  const besideY = clampY(anchor[1] - Math.round(h / 3)); // a third above the line: centred-ish
  const ys = [besideY, clampY(anchor[1])];
  for (const y of ys) {
    for (const x of xs) {
      const b: BBox = [x, y, x + GRAPH_W, y + h];
      if (b[2] > 1000) break; // xs ascend: every later spot is further off the page
      if (free(b)) return b;
    }
  }

  // Below: start under the line, or just under an obstacle further down.
  const x0 = Math.max(0, Math.min(1000 - GRAPH_W, anchor[0]));
  const below = [anchor[3] + GAP, ...obstacles.map((o) => o[3] + GAP).filter((y) => y > anchor[3] + GAP)].sort((a, b) => a - b);
  for (const y of below) {
    const b: BBox = [x0, y, x0 + GRAPH_W, y + h];
    if (b[3] > 1000) break;
    if (free(b)) return b;
  }

  // A full page: overlap rather than drop the graph the student asked for.
  if (anchor[2] + GAP + GRAPH_W <= 1000) {
    return [anchor[2] + GAP, besideY, anchor[2] + GAP + GRAPH_W, besideY + h];
  }
  const y = Math.min(1000 - h, anchor[3] + GAP);
  return [x0, y, x0 + GRAPH_W, y + h];
}
