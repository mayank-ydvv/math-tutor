import type { TutorMark } from "@/lib/tutorStore";

/** Marks worth keeping across devices. Highlights are per-turn, regions are debug. */
export const SYNCED_KINDS = new Set<TutorMark["kind"]>(["mistake", "handwriting", "graph"]);

export interface MarkDiff {
  added: TutorMark[];
  removed: string[];
}

/** What changed between two mark maps. O(A). */
export function diffMarks(prev: ReadonlyMap<string, TutorMark>, next: ReadonlyMap<string, TutorMark>): MarkDiff {
  const added: TutorMark[] = [];
  const removed: string[] = [];
  for (const [id, m] of next) if (!prev.has(id) && SYNCED_KINDS.has(m.kind)) added.push(m);
  for (const [id, m] of prev) if (!next.has(id) && SYNCED_KINDS.has(m.kind)) removed.push(id);
  return { added, removed };
}

type Vec = { x: number; y: number; z?: number };
type Rect = { x: number; y: number; w: number; h: number };

/** Stroke points, world → page coords (0–1000), with pressure. O(points). */
export function toPagePoints(points: readonly Vec[], originX: number, originY: number, page: Rect): number[][] {
  return points.map((p) => [
    +(((originX + p.x - page.x) / page.w) * 1000).toFixed(2),
    +(((originY + p.y - page.y) / page.h) * 1000).toFixed(2),
    +(p.z ?? 0.5).toFixed(2),
  ]);
}

/** Page coords → a shape origin and points relative to it (what a draw shape stores). O(points). */
export function fromPagePoints(points: readonly number[][], page: Rect): { x: number; y: number; points: Vec[] } {
  const world = points.map(([px = 0, py = 0, z = 0.5]) => ({
    x: page.x + (px / 1000) * page.w,
    y: page.y + (py / 1000) * page.h,
    z,
  }));
  const x = Math.min(...world.map((p) => p.x));
  const y = Math.min(...world.map((p) => p.y));
  return { x, y, points: world.map((p) => ({ x: p.x - x, y: p.y - y, z: p.z })) };
}
