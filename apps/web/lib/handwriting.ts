import type { BBox } from "./coords";

/** Seeded PRNG (mulberry32 over an FNV-1a hash), so the same annotation id jitters the
 * same way on every device. O(len(seed)) to seed, O(1) per number. */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lines with no TeX commands, scripts or groups are written with the handwriting font. */
export function isPlainText(latex: string): boolean {
  return !/[\\^_{}]/.test(latex);
}

export const MAX_ROTATE_DEG = 2;
export const MAX_BASELINE_PX = 1.5;

export interface GlyphJitter {
  /** Per-glyph rotation in degrees, for SVG `<text rotate="…">`. */
  rotate: number[];
  /** Per-glyph *relative* baseline shift for SVG `dy`, so absolute offsets stay within ±1.5. */
  dy: number[];
}

/** Jitter for each glyph of a text line (spec §8.8). O(n). */
export function glyphJitter(id: string, text: string): GlyphJitter {
  const rand = seededRandom(id);
  const rotate: number[] = [];
  const dy: number[] = [];
  let prev = 0;
  for (let i = 0; i < [...text].length; i++) {
    rotate.push(+((rand() * 2 - 1) * MAX_ROTATE_DEG).toFixed(2));
    const offset = (rand() * 2 - 1) * MAX_BASELINE_PX;
    dy.push(+(offset - prev).toFixed(2));
    prev = offset;
  }
  return { rotate, dy };
}

/** One rotation + vertical shift for a whole MathJax group. */
export function groupJitter(id: string): { rotate: number; dy: number } {
  const rand = seededRandom(`${id}:group`);
  return {
    rotate: +((rand() * 2 - 1) * MAX_ROTATE_DEG * 0.5).toFixed(2),
    dy: +((rand() * 2 - 1) * MAX_BASELINE_PX).toFixed(2),
  };
}

/**
 * Where a written line goes: directly below `anchor`, left-aligned to it, same line
 * height. `stack` > 0 puts later lines under earlier ones. Page coords. O(1).
 */
export function placeBelow(anchor: BBox, stack: number, widthHint: number): BBox {
  const h = Math.max(12, anchor[3] - anchor[1]);
  const gap = h * 0.35;
  const y0 = anchor[3] + gap + stack * (h + gap);
  const x1 = Math.min(1000, anchor[0] + Math.max(widthHint, h * 2));
  return [anchor[0], Math.round(y0), Math.round(x1), Math.round(Math.min(1000, y0 + h))];
}

/** Rough width of a written line, page units, for the placement box. */
export function estimateWidth(latex: string, lineHeight: number): number {
  const visible = latex.replace(/\\[a-zA-Z]+/g, "x").replace(/[{}^_\\\s]/g, "");
  return Math.max(1, visible.length) * lineHeight * 0.55;
}

/** Left-to-right reveal: 300–600 ms depending on length (spec §8.8). */
export function revealMs(latex: string): number {
  return Math.round(Math.min(600, 300 + latex.length * 15));
}

/** tldraw's named pen colours → ink colour for the tutor's handwriting. */
const PEN_COLORS: Record<string, string> = {
  black: "#1d1d1d",
  grey: "#9fa8b2",
  "light-violet": "#e085f4",
  violet: "#ae3ec9",
  blue: "#4465e9",
  "light-blue": "#4ba1f1",
  yellow: "#f1ac4b",
  orange: "#e16919",
  green: "#099268",
  "light-green": "#4cb05e",
  "light-red": "#f87777",
  red: "#e03131",
  white: "#1d1d1d", // white ink would vanish on paper
};

export function penColorHex(name: string | undefined): string {
  return (name && PEN_COLORS[name]) || PEN_COLORS.black!;
}
