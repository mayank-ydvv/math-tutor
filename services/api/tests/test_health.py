from fastapi.testclient import TestClient

from app.main import app


def test_health_returns_ok() -> None:
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"ok": True}


def test_cors_allows_web_origin() -> None:
    client = TestClient(app)
    res = client.options(
        "/health",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert res.headers.get("access-control-allow-origin") == "http://localhost:3000"


def test_cors_allows_each_configured_origin() -> None:
    client = TestClient(app)
    for origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
        res = client.options(
            "/health", headers={"Origin": origin, "Access-Control-Request-Method": "GET"}
        )
        assert res.headers.get("access-control-allow-origin") == origin
    res = client.options(
        "/health",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert "access-control-allow-origin" not in res.headers


def test_web_origins_parsing() -> None:
    from app.config import Settings

    s = Settings(_env_file=None, web_origin=" http://a:3000/ , ,http://b:3000")
    assert s.web_origins() == ["http://a:3000", "http://b:3000"]
