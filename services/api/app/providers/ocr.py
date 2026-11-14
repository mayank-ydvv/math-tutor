"""Math OCR. Default: Gemini vision. Alt: Mathpix. Must return LaTeX + bbox per line."""

from dataclasses import dataclass
from typing import Protocol

from app.config import Settings
from app.providers import ProviderNotConfiguredError

BBox = tuple[int, int, int, int]  # x0, y0, x1, y1 in page coords (0-1000)


@dataclass(frozen=True, slots=True)
class OcrLine:
    latex: str
    bbox: BBox


class MathOCR(Protocol):
    async def read_lines(self, image_webp: bytes, region: BBox) -> list[OcrLine]:
        """OCR a page region. Returned bboxes are in page coords, top-to-bottom."""
        ...


class FakeOCR:
    def __init__(self, lines: list[OcrLine] | None = None) -> None:
        self.lines = lines or []

    async def read_lines(self, image_webp: bytes, region: BBox) -> list[OcrLine]:
        return self.lines


def make_ocr(settings: Settings) -> MathOCR:
    if settings.ocr_provider == "fake":
        return FakeOCR()
    raise ProviderNotConfiguredError(f"OCR provider '{settings.ocr_provider}' is not wired yet")
