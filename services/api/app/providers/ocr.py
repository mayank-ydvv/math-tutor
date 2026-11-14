"""Math OCR. Default: Gemini vision. Alt: Mathpix. Returns LaTeX + bbox per line."""

from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.config import Settings
from app.providers import ProviderNotConfiguredError
from app.providers.llm import LLMClient, make_llm

BBox = tuple[int, int, int, int]  # x0, y0, x1, y1 in page coords (0-1000)


@dataclass(frozen=True, slots=True)
class OcrLine:
    latex: str
    bbox: BBox


class MathOCR(Protocol):
    async def read_lines(self, image_webp: bytes, region: BBox) -> list[OcrLine]:
        """OCR an image of page `region`. Returned bboxes are page coords, top to bottom."""
        ...


OCR_SYSTEM = (
    "You transcribe math from images of a student's notebook page. Return every line of "
    "handwritten or printed math or text, top to bottom, as LaTeX (no $ delimiters). "
    "box_2d is [ymin, xmin, ymax, xmax] of the line in the image, normalized to 0-1000. "
    "Merge pieces that belong to one written line. Skip ruling lines and margins."
)
OCR_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "lines": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "latex": {"type": "string"},
                    "box_2d": {"type": "array", "items": {"type": "integer"}},
                },
                "required": ["latex", "box_2d"],
            },
        }
    },
    "required": ["lines"],
}


def image_box_to_page(box: list[int], region: BBox) -> BBox:
    """Map Gemini's [ymin,xmin,ymax,xmax] (0-1000 of the image) into page coords. O(1)."""
    ymin, xmin, ymax, xmax = (min(1000, max(0, int(v))) for v in box[:4])
    x0, y0, x1, y1 = region
    w, h = x1 - x0, y1 - y0
    return (
        round(x0 + xmin * w / 1000),
        round(y0 + ymin * h / 1000),
        round(x0 + xmax * w / 1000),
        round(y0 + ymax * h / 1000),
    )


class LLMVisionOCR:
    def __init__(self, llm: LLMClient, model: str) -> None:
        self.llm = llm
        self.model = model

    async def read_lines(self, image_webp: bytes, region: BBox) -> list[OcrLine]:
        out = await self.llm.complete_json(
            system=OCR_SYSTEM,
            user="Transcribe the lines.",
            model=self.model,
            schema=OCR_SCHEMA,
            image_webp=image_webp,
        )
        lines: list[OcrLine] = []
        for item in out.get("lines", []):
            latex = str(item.get("latex", "")).strip()
            box = item.get("box_2d")
            if latex and isinstance(box, list) and len(box) >= 4:
                lines.append(OcrLine(latex, image_box_to_page(box, region)))
        lines.sort(key=lambda ln: (ln.bbox[1], ln.bbox[0]))
        return lines


class FakeOCR:
    def __init__(self, lines: list[OcrLine] | None = None) -> None:
        self.lines = lines or []

    async def read_lines(self, image_webp: bytes, region: BBox) -> list[OcrLine]:
        return self.lines


def make_ocr(settings: Settings, http: httpx.AsyncClient) -> MathOCR:
    match settings.ocr_provider:
        case "fake":
            return FakeOCR()
        case "gemini":
            gemini = settings.model_copy(update={"llm_provider": "gemini"})
            return LLMVisionOCR(make_llm(gemini, http), settings.ocr_model_name())
        case _:
            raise ProviderNotConfiguredError(
                f"OCR provider '{settings.ocr_provider}' is not wired yet"
            )
