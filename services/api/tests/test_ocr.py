from app.providers.llm import FakeLLM
from app.providers.ocr import LLMVisionOCR, image_box_to_page


def test_image_box_maps_into_the_region() -> None:
    # Full page: identity (with axis swap from [ymin,xmin,ymax,xmax]).
    assert image_box_to_page([100, 200, 150, 800], (0, 0, 1000, 1000)) == (200, 100, 800, 150)
    # Sub-region of the page.
    assert image_box_to_page([0, 0, 1000, 1000], (120, 400, 880, 520)) == (120, 400, 880, 520)
    assert image_box_to_page([500, 500, 500, 500], (100, 100, 300, 300)) == (200, 200, 200, 200)


async def test_vision_ocr_sorts_and_filters_lines() -> None:
    llm = FakeLLM(
        json_reply={
            "lines": [
                {"latex": "2x = 4", "box_2d": [300, 100, 340, 500]},
                {"latex": "2x + 3 = 7", "box_2d": [200, 100, 240, 500]},
                {"latex": "", "box_2d": [0, 0, 1, 1]},
                {"latex": "junk", "box_2d": [1, 2]},
            ]
        }
    )
    lines = await LLMVisionOCR(llm, "m").read_lines(b"img", (0, 0, 1000, 1000))
    assert [ln.latex for ln in lines] == ["2x + 3 = 7", "2x = 4"]
    assert lines[0].bbox == (100, 200, 500, 240)
