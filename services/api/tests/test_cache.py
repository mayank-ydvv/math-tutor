from app.cache import LineCache
from app.providers.ocr import OcrLine

L1 = OcrLine("2x + 3 = 7", (100, 200, 500, 240))
L2 = OcrLine("2x = 10", (100, 260, 400, 300))
FULL = (0, 0, 1000, 1000)


def test_new_lines_get_sequential_ids_and_are_changed() -> None:
    c = LineCache()
    up = c.apply_region("p", FULL, [L1, L2])
    assert [ln.id for ln in up.lines] == ["L1", "L2"]
    assert [ln.id for ln in up.changed] == ["L1", "L2"]
    assert up.removed == []


def test_cached_lines_are_not_changed_again() -> None:
    c = LineCache()
    c.apply_region("p", FULL, [L1, L2])
    # Same text, slightly different OCR box and spacing: a cache hit, no new work.
    again = c.apply_region("p", FULL, [OcrLine("2x+3=7", (102, 201, 498, 242)), L2])
    assert [ln.id for ln in again.lines] == ["L1", "L2"]
    assert again.changed == [] and again.removed == []


def test_rewritten_line_gets_a_new_id_and_the_old_one_is_removed() -> None:
    c = LineCache()
    c.apply_region("p", FULL, [L1, L2])
    up = c.apply_region("p", (80, 250, 600, 320), [OcrLine("2x = 4", (100, 260, 400, 300))])
    assert [ln.id for ln in up.changed] == ["L3"]
    assert up.removed == ["L2"]
    page = c.page("p")
    assert set(page.by_id) == {"L1", "L3"}


def test_lines_outside_the_region_are_untouched() -> None:
    c = LineCache()
    c.apply_region("p", FULL, [L1, L2])
    up = c.apply_region("p", (0, 600, 1000, 700), [])
    assert up.removed == [] and len(c) == 2


def test_repeated_text_in_two_places_is_two_lines() -> None:
    c = LineCache()
    a = OcrLine("x = 2", (100, 200, 300, 240))
    b = OcrLine("x = 2", (100, 700, 300, 740))
    up = c.apply_region("p", FULL, [a, b])
    assert [ln.id for ln in up.lines] == ["L1", "L2"]


def test_neighbours_follow_reading_order() -> None:
    c = LineCache()
    up = c.apply_region("p", FULL, [L2, L1])
    page = c.page("p")
    first = next(ln for ln in up.lines if ln.latex == L1.latex)
    second = next(ln for ln in up.lines if ln.latex == L2.latex)
    assert page.neighbour(second, -1) is first
    assert page.neighbour(first, 1) is second
    assert page.neighbour(first, -1) is None


def test_pages_are_independent() -> None:
    c = LineCache()
    c.apply_region("a", FULL, [L1])
    up = c.apply_region("b", FULL, [L1])
    assert [ln.id for ln in up.changed] == ["L1"]
    assert len(c) == 2


def test_lru_evicts_old_pages_beyond_the_budget() -> None:
    c = LineCache(max_lines=3)
    c.apply_region("old", FULL, [L1, L2])
    c.apply_region("mid", FULL, [L1])
    c.apply_region("new", FULL, [L1, L2])
    assert len(c) <= 3
    assert "old" not in c._pages and "new" in c._pages
