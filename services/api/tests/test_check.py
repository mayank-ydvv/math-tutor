import base64
from typing import Any

from fastapi.testclient import TestClient

from app.deps import Providers
from app.providers import ProviderError
from app.providers.llm import FakeLLM
from app.providers.ocr import FakeOCR, OcrLine

REGION = base64.b64encode(b"RIFF....WEBPfake").decode()
LINE1 = OcrLine("2x + 3 = 7", (100, 200, 500, 240))


def post(client: TestClient, **over: Any) -> dict[str, Any]:
    body = {"pageId": "p1", "region": REGION, "bbox": [0, 150, 1000, 400], **over}
    res = client.post("/check", json=body)
    assert res.status_code == 200, res.text
    out: dict[str, Any] = res.json()
    return out


def test_wrong_step_is_flagged_with_an_llm_note(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 10", (100, 260, 400, 300))])
    llm = FakeLLM(json_reply={"note": "sign flipped when moving the 3"})
    fakes.llm = llm
    out = post(client)
    assert [ln["id"] for ln in out["lines"]] == ["L1", "L2"]
    assert out["mistakes"] == [{"lineId": "L2", "note": "sign flipped when moving the 3"}]
    assert "PREVIOUS: 2x + 3 = 7" in llm.last_user


def test_correct_step_is_not_flagged(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 4", (100, 260, 400, 300))])
    assert post(client)["mistakes"] == []


def test_unchanged_lines_are_not_rechecked(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 10", (100, 260, 400, 300))])
    assert len(post(client)["mistakes"]) == 1
    calls: list[tuple[str, str]] = []
    real = fakes.checker.check

    async def spy(prev: str, curr: str) -> Any:
        calls.append((prev, curr))
        return await real(prev, curr)

    fakes.checker.check = spy  # type: ignore[method-assign,assignment]
    out = post(client)  # same OCR again: every line is a cache hit
    assert calls == [] and out["mistakes"] == []


def test_fixing_a_line_removes_the_old_id(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 10", (100, 260, 400, 300))])
    post(client)
    fakes.ocr = FakeOCR([OcrLine("2x = 4", (100, 260, 400, 300))])
    out = post(client, bbox=[80, 250, 600, 320])
    assert out["removed"] == ["L2"]
    assert [ln["id"] for ln in out["lines"]] == ["L3"]
    assert out["mistakes"] == []


def test_changing_a_line_rechecks_the_line_below(client: TestClient, fakes: Providers) -> None:
    # 2x+3=7 → 2x=4 (ok) → x=5 (wrong). Rewrite line 2 as 2x=10: now line 2 is wrong
    # and x=5 does follow from it, so its old flag is cleared.
    fakes.ocr = FakeOCR(
        [LINE1, OcrLine("2x = 4", (100, 260, 400, 300)), OcrLine("x = 5", (100, 320, 300, 360))]
    )
    first = post(client)
    assert [m["lineId"] for m in first["mistakes"]] == ["L3"]
    fakes.ocr = FakeOCR([OcrLine("2x = 10", (100, 260, 400, 300))])
    out = post(client, bbox=[80, 250, 600, 310])
    assert [m["lineId"] for m in out["mistakes"]] == ["L4"]
    assert "L3" in out["cleared"]


def test_far_apart_lines_are_different_problems(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("x = 9", (100, 600, 300, 640))])
    assert post(client, bbox=[0, 0, 1000, 1000])["mistakes"] == []


def test_llm_failure_falls_back_to_a_plain_note(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 10", (100, 260, 400, 300))])

    class Broken(FakeLLM):
        async def complete_json(self, **kw: Any) -> dict[str, Any]:
            raise ProviderError("quota")

    fakes.llm = Broken()
    out = post(client)
    assert out["mistakes"][0]["note"] == "This step doesn't follow from the line above."


def test_long_notes_are_clamped(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([LINE1, OcrLine("2x = 10", (100, 260, 400, 300))])
    fakes.llm = FakeLLM(json_reply={"note": "word " * 40})
    assert len(post(client)["mistakes"][0]["note"]) <= 80


def test_ocr_failure_is_503(client: TestClient, fakes: Providers) -> None:
    class Down(FakeOCR):
        async def read_lines(self, image_webp: bytes, region: Any) -> list[OcrLine]:
            raise ProviderError("down")

    fakes.ocr = Down()
    body = {"pageId": "p1", "region": REGION, "bbox": [0, 0, 1000, 1000]}
    assert client.post("/check", json=body).status_code == 503


def test_rejects_bad_bbox(client: TestClient) -> None:
    body = {"pageId": "p1", "region": REGION, "bbox": [500, 0, 100, 10]}
    assert client.post("/check", json=body).status_code == 422
