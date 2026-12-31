from __future__ import annotations

import httpx
import pytest

from app.deezer import (
    DEEZER_BASE_URL,
    DeezerClient,
    DeezerNotFoundError,
    DeezerUpstreamError,
)


def make_client(handler, **kwargs) -> tuple[DeezerClient, list[httpx.Request]]:
    requests: list[httpx.Request] = []

    def wrapped(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return handler(request)

    client = DeezerClient(transport=httpx.MockTransport(wrapped), **kwargs)
    return client, requests


def test_default_base_url_is_fixed_deezer_host():
    assert DEEZER_BASE_URL == "https://api.deezer.com"


def test_search_maps_contract_fields_only_and_drops_malformed():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": 123,
                        "title": "Full title",
                        "title_short": "Short",
                        "title_version": "Live",
                        "artist": {"id": 9, "name": "Artist"},
                        "preview": "https://cdns-preview.example/1.mp3",
                        "album": {"title": "Secret album"},
                        "readable": True,
                    },
                    {
                        "id": "456",
                        "title": "Only full title",
                        "artist": {"name": "Second"},
                        "preview": "",
                    },
                    {"id": "not-digits", "title_short": "Bad", "artist": {"name": "A"}},
                    {"id": 7, "title_short": "No artist", "artist": None},
                    "garbage",
                ],
                "total": 5,
                "next": "https://api.deezer.com/search/track?index=5",
            },
            request=request,
        )

    client, requests = make_client(handler)
    items = client.search_tracks("  test query  ")

    assert items == [
        {
            "id": "123",
            "title": "Short",
            "artist": "Artist",
            "preview": "https://cdns-preview.example/1.mp3",
            "version": "Live",
        },
        {
            "id": "456",
            "title": "Only full title",
            "artist": "Second",
            "preview": "",
            "version": "",
        },
    ]
    assert len(requests) == 1
    request = requests[0]
    assert request.url.scheme == "https"
    assert request.url.host == "api.deezer.com"
    assert request.url.path == "/search/track"
    assert request.url.params["q"] == "  test query  "
    assert request.url.params["limit"] == "25"


def test_search_caps_items_at_25():
    def handler(request: httpx.Request) -> httpx.Response:
        data = [
            {
                "id": index,
                "title_short": f"T{index}",
                "artist": {"name": "A"},
                "preview": "",
            }
            for index in range(60)
        ]
        return httpx.Response(200, json={"data": data}, request=request)

    client, _ = make_client(handler)
    assert len(client.search_tracks("q")) == 25


def test_search_error_body_in_http_200_raises_upstream():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"error": {"type": "Exception", "message": "Quota", "code": 4}},
            request=request,
        )

    client, _ = make_client(handler)
    with pytest.raises(DeezerUpstreamError):
        client.search_tracks("q")


def test_track_maps_contract_and_null_preview():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "id": 555,
                "title_short": "Short",
                "title": "Long",
                "title_version": "Instrumental",
                "artist": {"name": "Artist"},
                "preview": "",
                "album": {"title": "Hidden"},
                "bpm": 120,
            },
            request=request,
        )

    client, requests = make_client(handler)
    track = client.get_track("555")

    assert track == {
        "id": "555",
        "title": "Short",
        "artist": "Artist",
        "preview": None,
        "version": "Instrumental",
    }
    assert requests[0].url.host == "api.deezer.com"
    assert requests[0].url.path == "/track/555"


def test_track_missing_preview_is_null_and_invalid_preview_dropped():
    for raw_preview in (None, "http://insecure.example/1.mp3", 42):
        def handler(request: httpx.Request, raw_preview=raw_preview) -> httpx.Response:
            payload = {
                "id": "10",
                "title": "T",
                "artist": {"name": "A"},
            }
            if raw_preview is not None:
                payload["preview"] = raw_preview
            return httpx.Response(200, json=payload, request=request)

        client, _ = make_client(handler)
        assert client.get_track("10")["preview"] is None


def test_track_error_800_raises_not_found():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"error": {"type": "DataException", "message": "no data", "code": 800}},
            request=request,
        )

    client, _ = make_client(handler)
    with pytest.raises(DeezerNotFoundError):
        client.get_track("999")


def test_track_other_deezer_error_raises_upstream():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"error": {"type": "Exception", "message": "quota", "code": 4}},
            request=request,
        )

    client, _ = make_client(handler)
    with pytest.raises(DeezerUpstreamError):
        client.get_track("999")


def test_non_200_invalid_json_and_non_object_raise_upstream():
    responses = [
        httpx.Response(500, text="boom"),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=["not", "an", "object"]),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    client, _ = make_client(handler)
    for _ in range(3):
        with pytest.raises(DeezerUpstreamError):
            client.get_track("1")


def test_cache_free_two_track_calls_hit_transport_twice():
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "id": 42,
                "title": "T",
                "artist": {"name": "A"},
                "preview": f"https://cdn.example/{calls}.mp3",
            },
            request=request,
        )

    client, requests = make_client(handler)
    first = client.get_track("42")
    second = client.get_track("42")
    assert calls == 2
    assert len(requests) == 2
    assert first["preview"] != second["preview"]


def test_invalid_track_id_rejected_before_any_request():
    client, requests = make_client(lambda request: httpx.Response(200, json={}))
    for bad in ("12a", "../1", "1/2", "", "١٢٣", "1" * 21):
        with pytest.raises(ValueError):
            client.get_track(bad)
    assert requests == []


def test_transport_error_raises_upstream():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    client, _ = make_client(handler)
    with pytest.raises(DeezerUpstreamError):
        client.search_tracks("q")


def test_injectable_base_url_used_only_as_library_config():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"data": []}, request=request)

    client, requests = make_client(handler, base_url="https://deezer.test")
    client.search_tracks("q")
    assert requests[0].url.host == "deezer.test"
    assert requests[0].url.params["q"] == "q"
