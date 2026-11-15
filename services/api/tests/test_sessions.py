import base64

from fastapi.testclient import TestClient

from app.deps import Providers
from app.providers.ocr import FakeOCR, OcrLine


def test_delete_session_forgets_cached_lines(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([OcrLine("2x + 3 = 7", (100, 200, 500, 240))])
    region = base64.b64encode(b"img").decode()
    client.post("/check", json={"pageId": "pa", "region": region, "bbox": [0, 0, 1000, 1000]})
    client.post("/check", json={"pageId": "pb", "region": region, "bbox": [0, 0, 1000, 1000]})
    assert len(fakes.lines) == 2

    res = client.delete("/sessions/s1", params=[("pageId", "pa"), ("pageId", "nope")])
    assert res.status_code == 204
    assert fakes.lines.known_lines("pa") == []
    assert len(fakes.lines.known_lines("pb")) == 1
    assert len(fakes.lines) == 1


def test_delete_without_pages_is_a_no_op(client: TestClient) -> None:
    assert client.delete("/sessions/s1").status_code == 204
