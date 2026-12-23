from __future__ import annotations

import json

import httpx
from fastapi.testclient import TestClient

from app.deezer import DeezerClient
from app.limits import DeezerRateLimiter, SearchRateLimiter
from app.main import SEARCH_RATE_LIMIT, TRACK_RATE_LIMIT, create_app


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


def search_handler(request: httpx.Request) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "data": [
                {
                    "id": 1,
                    "title": "Track",
                    "artist": {"name": "Artist"},
                    "preview": "https://cdns-preview.example/1.mp3",
                }
            ]
        },
        request=request,
    )


def build_client(monkeypatch, tmp_path, peer: str) -> TestClient:
    flags_path = tmp_path / "flags.json"
    flags_path.write_text(
        json.dumps({"soundtrack": True, "serverNlp": False, "links": False}),
        encoding="utf-8",
    )
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    monkeypatch.setenv("TRUSTED_PROXIES", "172.28.0.0/24")
    clock = FakeClock()
    deezer = DeezerClient(
        transport=httpx.MockTransport(search_handler),
        limiter=DeezerRateLimiter(clock=clock, sleep=clock.sleep),
    )
    application = create_app(
        deezer=deezer,
        search_limiter=SearchRateLimiter(limit=SEARCH_RATE_LIMIT, clock=clock),
        track_limiter=SearchRateLimiter(limit=TRACK_RATE_LIMIT, clock=clock),
    )
    return TestClient(application, client=(peer, 50000))


def test_trusted_proxy_cidr_uses_xff_from_peer_inside_subnet(monkeypatch, tmp_path):
    client = build_client(monkeypatch, tmp_path, peer="172.28.0.10")

    for _ in range(SEARCH_RATE_LIMIT):
        response = client.get(
            "/api/search",
            params={"q": "x"},
            headers={"X-Forwarded-For": "203.0.113.10"},
        )
        assert response.status_code == 200

    limited = client.get(
        "/api/search",
        params={"q": "x"},
        headers={"X-Forwarded-For": "203.0.113.10"},
    )
    assert limited.status_code == 429
    assert limited.json() == {"error": "rate_limited"}
    assert limited.headers["Retry-After"] == "60"

    other_client = client.get(
        "/api/search",
        params={"q": "x"},
        headers={"X-Forwarded-For": "203.0.113.11"},
    )
    assert other_client.status_code == 200


def test_trusted_proxy_cidr_ignores_xff_from_peer_outside_subnet(monkeypatch, tmp_path):
    client = build_client(monkeypatch, tmp_path, peer="172.28.1.10")

    for index in range(SEARCH_RATE_LIMIT):
        response = client.get(
            "/api/search",
            params={"q": "x"},
            headers={"X-Forwarded-For": f"203.0.113.{index}"},
        )
        assert response.status_code == 200

    spoofed = client.get(
        "/api/search",
        params={"q": "x"},
        headers={"X-Forwarded-For": "203.0.113.99"},
    )
    assert spoofed.status_code == 429
    assert spoofed.json() == {"error": "rate_limited"}
    assert spoofed.headers["Retry-After"] == "60"
