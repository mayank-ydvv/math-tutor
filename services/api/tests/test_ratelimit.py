import base64

from fastapi.testclient import TestClient

from app.deps import Providers
from app.ratelimit import RateLimiter


def test_bucket_allows_a_burst_then_refills() -> None:
    rl = RateLimiter(capacity=3, per_seconds=3)  # 1 token per second
    assert [rl.take("a", now=0) for _ in range(3)] == [0, 0, 0]
    wait = rl.take("a", now=0)
    assert 0.9 < wait <= 1.0
    assert rl.take("a", now=1.01) == 0  # one token back after a second
    assert rl.take("b", now=0) == 0  # clients are independent


def test_memory_is_bounded() -> None:
    rl = RateLimiter(capacity=1, per_seconds=60, max_clients=2)
    for k in ("a", "b", "c"):
        rl.take(k, now=0)
    assert len(rl._buckets) == 2 and "a" not in rl._buckets


def test_ask_returns_429_with_retry_after(client: TestClient, fakes: Providers) -> None:
    fakes.ask_limit = RateLimiter(capacity=2, per_seconds=60)
    body = {
        "sessionId": "s",
        "pageId": "p",
        "transcript": "how",
        "lines": [{"id": "L1", "latex": "x"}],
    }
    assert [client.post("/ask", json=body).status_code for _ in range(2)] == [200, 200]
    res = client.post("/ask", json=body)
    assert res.status_code == 429 and int(res.headers["retry-after"]) >= 1


def test_check_is_limited_per_client_ip(client: TestClient, fakes: Providers) -> None:
    fakes.check_limit = RateLimiter(capacity=1, per_seconds=60)
    fakes.settings = fakes.settings.model_copy(update={"trust_proxy": True})
    body = {"pageId": "p", "region": base64.b64encode(b"x").decode(), "bbox": [0, 0, 10, 10]}
    assert (
        client.post("/check", json=body, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 200
    )
    assert (
        client.post("/check", json=body, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 429
    )
    assert (
        client.post("/check", json=body, headers={"x-forwarded-for": "2.2.2.2"}).status_code == 200
    )


def test_forwarded_header_is_ignored_unless_behind_a_proxy(
    client: TestClient, fakes: Providers
) -> None:
    fakes.check_limit = RateLimiter(capacity=1, per_seconds=60)
    body = {"pageId": "p", "region": base64.b64encode(b"x").decode(), "bbox": [0, 0, 10, 10]}
    assert (
        client.post("/check", json=body, headers={"x-forwarded-for": "1.1.1.1"}).status_code == 200
    )
    # A different fake header doesn't buy a fresh bucket.
    assert (
        client.post("/check", json=body, headers={"x-forwarded-for": "9.9.9.9"}).status_code == 429
    )
