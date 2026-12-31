from __future__ import annotations

from typing import Any

import httpx

from app.limits import DeezerRateLimiter

DEEZER_BASE_URL = "https://api.deezer.com"
DEEZER_SEARCH_LIMIT = 25
TEXT_MAX_LENGTH = 256
VERSION_MAX_LENGTH = 128
PREVIEW_MAX_LENGTH = 2048
TRACK_ID_MAX_LENGTH = 20


class DeezerUpstreamError(Exception):
    """Deezer error body, transport failure, or invalid response shape."""


class DeezerNotFoundError(Exception):
    """Deezer answered with track error code 800."""


def _is_digits(value: str) -> bool:
    return bool(value) and value.isascii() and value.isdigit()


def _to_id(value: Any) -> str | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        value = str(value) if value >= 0 else ""
    if not isinstance(value, str) or not _is_digits(value):
        return None
    return value


def _to_text(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    return value[:TEXT_MAX_LENGTH]


def _to_preview(value: Any) -> str | None:
    if not isinstance(value, str) or not value or len(value) > PREVIEW_MAX_LENGTH:
        return None
    if not value.startswith("https://"):
        return None
    return value


def _artist_name(item: dict[str, Any]) -> str | None:
    artist = item.get("artist")
    if not isinstance(artist, dict):
        return None
    return _to_text(artist.get("name"))


def _title(item: dict[str, Any]) -> str | None:
    return _to_text(item.get("title_short") or item.get("title"))


def _version(item: dict[str, Any]) -> str | None:
    raw = item.get("title_version")
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    return cleaned[:VERSION_MAX_LENGTH]


def _has_error(payload: dict[str, Any]) -> tuple[bool, int | None]:
    error = payload.get("error")
    if error is None:
        return False, None
    code: int | None = None
    if isinstance(error, dict):
        raw_code = error.get("code")
        if isinstance(raw_code, int) and not isinstance(raw_code, bool):
            code = raw_code
        elif isinstance(raw_code, str) and raw_code.isascii() and raw_code.isdigit():
            code = int(raw_code)
    return True, code


def _map_search_item(item: Any) -> dict[str, str] | None:
    if not isinstance(item, dict):
        return None
    item_id = _to_id(item.get("id"))
    title = _title(item)
    artist = _artist_name(item)
    if item_id is None or title is None or artist is None:
        return None
    return {
        "id": item_id,
        "title": title,
        "artist": artist,
        "preview": _to_preview(item.get("preview")) or "",
        "version": _version(item) or "",
    }


def _map_track(payload: dict[str, Any], requested_id: str) -> dict[str, str | None]:
    raw_id = payload.get("id")
    item_id = _to_id(raw_id)
    if item_id is None:
        if raw_id is None:
            item_id = requested_id
        else:
            raise DeezerUpstreamError("invalid track id")
    title = _title(payload)
    artist = _artist_name(payload)
    if title is None or artist is None:
        raise DeezerUpstreamError("invalid track payload")
    return {
        "id": item_id,
        "title": title,
        "artist": artist,
        "preview": _to_preview(payload.get("preview")),
        "version": _version(payload),
    }


class DeezerClient:
    def __init__(
        self,
        *,
        transport: httpx.BaseTransport | None = None,
        base_url: str = DEEZER_BASE_URL,
        limiter: DeezerRateLimiter | None = None,
        timeout: float = 10.0,
    ) -> None:
        self._client = httpx.Client(
            base_url=base_url,
            transport=transport,
            timeout=timeout,
            trust_env=False,
            follow_redirects=False,
        )
        self._limiter = limiter or DeezerRateLimiter()

    def close(self) -> None:
        self._client.close()

    def _get_json(self, path: str, params: dict[str, str | int] | None = None) -> dict[str, Any]:
        self._limiter.acquire()
        try:
            response = self._client.get(path, params=params)
        except httpx.HTTPError as exc:
            raise DeezerUpstreamError("deezer request failed") from exc
        if response.status_code != 200:
            raise DeezerUpstreamError(f"deezer status {response.status_code}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise DeezerUpstreamError("deezer invalid json") from exc
        if not isinstance(payload, dict):
            raise DeezerUpstreamError("deezer unexpected payload")
        return payload

    def search_tracks(self, query: str) -> list[dict[str, str]]:
        payload = self._get_json(
            "/search/track",
            {"q": query, "limit": DEEZER_SEARCH_LIMIT},
        )
        has_error, _ = _has_error(payload)
        if has_error:
            raise DeezerUpstreamError("deezer returned error")
        data = payload.get("data")
        if not isinstance(data, list):
            raise DeezerUpstreamError("deezer search missing data")
        items: list[dict[str, str]] = []
        for raw in data[:DEEZER_SEARCH_LIMIT]:
            mapped = _map_search_item(raw)
            if mapped is not None:
                items.append(mapped)
        return items

    def get_track(self, track_id: str) -> dict[str, str | None]:
        if not _is_digits(track_id) or len(track_id) > TRACK_ID_MAX_LENGTH:
            raise ValueError("track_id must be 1-20 digits")
        payload = self._get_json(f"/track/{track_id}")
        has_error, code = _has_error(payload)
        if has_error:
            if code == 800:
                raise DeezerNotFoundError(track_id)
            raise DeezerUpstreamError("deezer returned error")
        return _map_track(payload, track_id)
