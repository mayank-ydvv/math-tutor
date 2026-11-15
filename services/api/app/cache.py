"""Line-hash cache (spec §8.3): OCR lines per page with stable ids.

A line whose text hash is already cached at the same place keeps its id and is never
parsed or checked again. Only new / changed lines (k) do work, so a pen-idle check
costs O(log L + k), not O(L). Bounded by an LRU over pages (5,000 lines total).
Persistence to the `ocr_lines` table comes with Supabase sync (Phase 6).
"""

import bisect
from collections import OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass, field

from app.math.parse import line_hash
from app.providers.ocr import BBox, OcrLine


@dataclass
class CachedLine:
    id: str
    hash: str
    latex: str
    bbox: BBox
    parsed_ok: bool = False
    verdict: str | None = None  # "ok" | "mistake" | "unknown", None = not checked yet
    note: str | None = None


def _overlap(a: BBox, b: BBox) -> bool:
    """Same written line: boxes overlap vertically by ≥ 50% of the shorter one. O(1)."""
    top, bottom = max(a[1], b[1]), min(a[3], b[3])
    shorter = max(1, min(a[3] - a[1], b[3] - b[1]))
    horizontal = min(a[2], b[2]) > max(a[0], b[0])
    return horizontal and (bottom - top) >= 0.5 * shorter


def _center_in(b: BBox, region: BBox) -> bool:
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    return region[0] <= cx <= region[2] and region[1] <= cy <= region[3]


@dataclass
class PageLines:
    by_id: dict[str, CachedLine] = field(default_factory=dict)
    by_hash: dict[str, list[str]] = field(default_factory=dict)  # same text can repeat on a page
    order: list[tuple[int, int, str]] = field(default_factory=list)  # (y0, x0, id), sorted
    next_id: int = 1

    def add(self, latex: str, bbox: BBox) -> CachedLine:
        line = CachedLine(f"L{self.next_id}", line_hash(latex), latex, bbox)
        self.next_id += 1
        self.by_id[line.id] = line
        self.by_hash.setdefault(line.hash, []).append(line.id)
        bisect.insort(self.order, (bbox[1], bbox[0], line.id))
        return line

    def remove(self, line_id: str) -> None:
        line = self.by_id.pop(line_id)
        ids = self.by_hash[line.hash]
        ids.remove(line_id)
        if not ids:
            del self.by_hash[line.hash]
        self.order.pop(bisect.bisect_left(self.order, (line.bbox[1], line.bbox[0], line_id)))

    def move(self, line: CachedLine, bbox: BBox) -> None:
        self.order.pop(bisect.bisect_left(self.order, (line.bbox[1], line.bbox[0], line.id)))
        line.bbox = bbox
        bisect.insort(self.order, (bbox[1], bbox[0], line.id))

    def in_region(self, region: BBox, slack: int = 60) -> list[CachedLine]:
        """Lines whose centre is in `region`. O(log L + lines in the y-band)."""
        lo = bisect.bisect_left(self.order, (region[1] - slack, -1, ""))
        hi = bisect.bisect_right(self.order, (region[3] + 1, 10_000, "~"))
        lines = (self.by_id[i] for _, _, i in self.order[lo:hi])
        return [ln for ln in lines if _center_in(ln.bbox, region)]

    def neighbour(self, line: CachedLine, step: int) -> CachedLine | None:
        """Line directly above (step=-1) or below (+1) in reading order. O(log L)."""
        i = bisect.bisect_left(self.order, (line.bbox[1], line.bbox[0], line.id)) + step
        return self.by_id[self.order[i][2]] if 0 <= i < len(self.order) else None


@dataclass
class RegionUpdate:
    lines: list[CachedLine]  # every OCR line in the region, with ids
    changed: list[CachedLine]  # new text (needs parsing + checking)
    removed: list[str]  # ids that were in the region but are gone (erased / rewritten)


class LineCache:
    def __init__(self, max_lines: int = 5000) -> None:
        self.max_lines = max_lines
        self._pages: OrderedDict[str, PageLines] = OrderedDict()
        self._count = 0

    def page(self, page_id: str) -> PageLines:
        p = self._pages.get(page_id)
        if p is None:
            p = self._pages[page_id] = PageLines()
        self._pages.move_to_end(page_id)
        return p

    def known_lines(self, page_id: str) -> list[CachedLine]:
        """Every cached line of a page, top to bottom, without touching LRU order. O(L)."""
        p = self._pages.get(page_id)
        return [] if p is None else [p.by_id[i] for _, _, i in p.order]

    def drop_page(self, page_id: str) -> bool:
        """Forget a page's lines (session deleted). O(L of that page)."""
        p = self._pages.pop(page_id, None)
        if p is None:
            return False
        self._count -= len(p.by_id)
        return True

    def __len__(self) -> int:
        return self._count

    def apply_region(self, page_id: str, region: BBox, ocr: Iterable[OcrLine]) -> RegionUpdate:
        """Merge a region's fresh OCR into the page. O(log L + k)."""
        page = self.page(page_id)
        stale = {ln.id: ln for ln in page.in_region(region)}
        lines: list[CachedLine] = []
        changed: list[CachedLine] = []
        for o in ocr:
            h = line_hash(o.latex)
            hit = next(
                (
                    page.by_id[i]
                    for i in page.by_hash.get(h, [])
                    if _overlap(page.by_id[i].bbox, o.bbox)
                ),
                None,
            )
            if hit is not None:
                stale.pop(hit.id, None)
                if hit.bbox != o.bbox:
                    page.move(hit, o.bbox)
                lines.append(hit)
                continue
            line = page.add(o.latex, o.bbox)
            self._count += 1
            lines.append(line)
            changed.append(line)
        for line_id in stale:
            page.remove(line_id)
            self._count -= 1
        self._evict()
        return RegionUpdate(lines, changed, list(stale))

    def _evict(self) -> None:
        # Drop least-recently-used pages (never the one just touched) until under budget.
        while self._count > self.max_lines and len(self._pages) > 1:
            _, old = self._pages.popitem(last=False)
            self._count -= len(old.by_id)
