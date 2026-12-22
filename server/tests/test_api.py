from __future__ import annotations

import json
import logging
import time

import httpx
from fastapi.testclient import TestClient

from app.deezer import DeezerClient
from app.limits import DeezerRateLimiter, SearchRateLimiter
from app.main import create_app


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0
        self.sleeps: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.now += seconds


def write_flags(path, soundtrack: bool) -> None:
    path.write_text(
        json.dumps({"soundtrack": soundtrack, "serverNlp": False, "links": False}),
        encoding="utf-8",
    )


def build_api(monkeypatch, tmp_path, handler, *, soundtrack: bool = True, clock=None):
    flags_path = tmp_path / "flags.json"
    write_flags(flags_path, soundtrack)
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    requests: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return handler(request)

    deezer_limiter = DeezerRateLimiter(
        clock=clock or time.monotonic,
        sleep=clock.sleep if clock is not None else time.sleep,
    )
    deezer = DeezerClient(
        transport=httpx.MockTransport(wrapped),
        limiter=deezer_limiter,
    )
    application = create_app(
        deezer=deezer,
        search_limiter=SearchRateLimiter(clock=clock or time.monotonic),
    )
    return TestClient(application), requests, flags_path


def search_handler(request: httpx.Request) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "data": [
                {
                    "id": 123,
                    "title": "Long title",
                    "title_short": "Short",
                    "artist": {"name": "Artist", "id": 9},
                    "preview": "https://cdns-preview.example/1.mp3",
                    "album": {"title": "Must not leak"},
                },
                {
                    "id": 456,
                    "title": "No preview",
                    "artist": {"name": "Other"},
                },
            ]
        },
        request=request,
    )


def track_handler(request: httpx.Request) -> httpx.Response:
    track_id = request.url.path.rsplit("/", 1)[-1]
    return httpx.Response(
        200,
        json={
            "id": int(track_id),
            "title_short": "Track",
            "artist": {"name": "Artist"},
            "preview": "https://cdns-preview.example/t.mp3",
            "bpm": 128,
        },
        request=request,
    )


def test_search_returns_only_contract_fields_and_trims_query(monkeypatch, tmp_path):
    client, requests, _ = build_api(monkeypatch, tmp_path, search_handler)
    response = client.get("/api/search", params={"q": "  kino  "})

    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "id": "123",
                "title": "Short",
                "artist": "Artist",
                "preview": "https://cdns-preview.example/1.mp3",
            },
            {"id": "456", "title": "No preview", "artist": "Other", "preview": ""},
        ]
    }
    assert requests[0].url.path == "/search/track"
    assert requests[0].url.params["q"] == "kino"
    assert response.headers["Cache-Control"] == "no-store"


def test_track_returns_contract_with_preview_and_null(monkeypatch, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/2"):
            return httpx.Response(
                200,
                json={
                    "id": 2,
                    "title": "No preview",
                    "artist": {"name": "A"},
                    "preview": "",
                },
                request=request,
            )
        return track_handler(request)

    client, requests, _ = build_api(monkeypatch, tmp_path, handler)

    first = client.get("/api/track/1")
    assert first.status_code == 200
    assert first.json() == {
        "id": "1",
        "title": "Track",
        "artist": "Artist",
        "preview": "https://cdns-preview.example/t.mp3",
    }
    second = client.get("/api/track/2")
    assert second.json() == {
        "id": "2",
        "title": "No preview",
        "artist": "A",
        "preview": None,
    }
    assert [request.url.path for request in requests] == ["/track/1", "/track/2"]


def test_query_validation_returns_error_shape(monkeypatch, tmp_path):
    client, requests, _ = build_api(monkeypatch, tmp_path, search_handler)

    for params in ({}, {"q": ""}, {"q": "   "}, {"q": "a" * 101}):
        response = client.get("/api/search", params=params)
        assert response.status_code == 422
        assert response.json() == {"error": "invalid_query"}
    assert requests == []

    ok = client.get("/api/search", params={"q": "a" * 100})
    assert ok.status_code == 200
    assert len(requests) == 1


def test_track_id_validation_returns_error_shape(monkeypatch, tmp_path):
    client, requests, _ = build_api(monkeypatch, tmp_path, track_handler)

    for bad in ("abc", "12a", "1.2", "-5", "1_000"):
        response = client.get(f"/api/track/{bad}")
        assert response.status_code == 422
        assert response.json() == {"error": "invalid_id"}
    assert requests == []


def test_deezer_error_body_search_returns_502_error_shape(monkeypatch, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"error": {"type": "Exception", "message": "Quota", "code": 4}},
            request=request,
        )

    client, _, _ = build_api(monkeypatch, tmp_path, handler)
    response = client.get("/api/search", params={"q": "x"})
    assert response.status_code == 502
    assert response.json() == {"error": "upstream_error"}


def test_track_error_800_returns_404_not_found(monkeypatch, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"error": {"type": "DataException", "message": "no data", "code": 800}},
            request=request,
        )

    client, _, _ = build_api(monkeypatch, tmp_path, handler)
    response = client.get("/api/track/999")
    assert response.status_code == 404
    assert response.json() == {"error": "not_found"}


def test_unknown_route_and_method_use_error_shape(monkeypatch, tmp_path):
    client, _, _ = build_api(monkeypatch, tmp_path, search_handler)

    missing = client.get("/api/missing")
    assert missing.status_code == 404
    assert missing.json() == {"error": "not_found"}

    wrong_method = client.post("/api/config")
    assert wrong_method.status_code == 405
    assert wrong_method.json() == {"error": "method_not_allowed"}


def test_soundtrack_flag_off_returns_503_without_restart(monkeypatch, tmp_path):
    client, requests, flags_path = build_api(monkeypatch, tmp_path, track_handler)

    assert client.get("/api/track/1").status_code == 200
    write_flags(flags_path, False)

    for path in ("/api/search?q=x", "/api/track/1"):
        response = client.get(path)
        assert response.status_code == 503
        assert response.json() == {"error": "soundtrack_disabled"}
    assert len(requests) == 1

    config = client.get("/api/config")
    assert config.status_code == 200
    assert config.json() == {"soundtrack": False, "serverNlp": False, "links": False}

    write_flags(flags_path, True)
    assert client.get("/api/track/1").status_code == 200
    assert len(requests) == 2


def test_search_rate_limit_30_per_minute_uses_client_ip(monkeypatch, tmp_path):
    clock = FakeClock()
    client, requests, _ = build_api(
        monkeypatch, tmp_path, search_handler, clock=clock
    )

    for index in range(30):
        response = client.get(
            "/api/search",
            params={"q": "x"},
            headers={"X-Forwarded-For": f"10.0.0.{index}"},
        )
        assert response.status_code == 200

    limited = client.get(
        "/api/search",
        params={"q": "x"},
        headers={"X-Forwarded-For": "203.0.113.99"},
    )
    assert limited.status_code == 429
    assert limited.json() == {"error": "rate_limited"}
    assert limited.headers["Retry-After"] == "60"
    assert len(requests) == 30

    clock.now = 30.0
    limited_again = client.get("/api/search", params={"q": "x"})
    assert limited_again.status_code == 429
    assert limited_again.headers["Retry-After"] == "30"

    clock.now = 60.0
    allowed = client.get("/api/search", params={"q": "x"})
    assert allowed.status_code == 200


def test_deezer_global_limiter_40_per_5s_waits_through_api(monkeypatch, tmp_path):
    clock = FakeClock()
    client, requests, _ = build_api(
        monkeypatch, tmp_path, track_handler, clock=clock
    )

    for _ in range(45):
        assert client.get("/api/track/1").status_code == 200

    assert len(requests) == 45
    assert clock.sleeps == [5.0]
    assert clock.now == 5.0


def test_no_preview_caching_between_calls(monkeypatch, tmp_path):
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "id": 77,
                "title": "T",
                "artist": {"name": "A"},
                "preview": f"https://cdns-preview.example/{calls}.mp3",
            },
            request=request,
        )

    client, requests, _ = build_api(monkeypatch, tmp_path, handler)
    first = client.get("/api/track/77")
    second = client.get("/api/track/77")

    assert calls == 2
    assert len(requests) == 2
    assert first.json()["preview"] != second.json()["preview"]
    assert requests[0].url.host == "api.deezer.com"
    assert requests[1].url.host == "api.deezer.com"


def test_only_fixed_deezer_host_is_called(monkeypatch, tmp_path):
    client, requests, _ = build_api(monkeypatch, tmp_path, search_handler)

    client.get("/api/search", params={"q": "https://evil.example/track/1"})
    client.get("/api/track/123")

    assert len(requests) == 2
    for request in requests:
        assert request.url.scheme == "https"
        assert request.url.host == "api.deezer.com"
    assert requests[0].url.params["q"] == "https://evil.example/track/1"


def test_no_body_or_query_logging(monkeypatch, tmp_path, caplog):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/track/"):
            return track_handler(request)
        return search_handler(request)

    client, _, _ = build_api(monkeypatch, tmp_path, handler)
    canary = "canary-secret-query-xyz"

    with caplog.at_level(logging.DEBUG):
        response = client.get("/api/search", params={"q": canary})
        assert response.status_code == 200
        assert client.get("/api/track/123").status_code == 200

    assert canary not in caplog.text
    assert "/api/search" not in caplog.text
    assert "/api/track" not in caplog.text
