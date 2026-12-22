from __future__ import annotations

import ipaddress
import json
import logging
import os
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.deezer import (
    TRACK_ID_MAX_LENGTH,
    DeezerClient,
    DeezerNotFoundError,
    DeezerUpstreamError,
)
from app.limits import SearchRateLimiter

DEFAULT_FLAGS_PATH = Path(__file__).resolve().parents[2] / "flags.json"
QUERY_MAX_LENGTH = 100
SEARCH_RATE_LIMIT = 30
TRACK_RATE_LIMIT = 60
DEFAULT_TRUSTED_PROXIES = "127.0.0.1,::1"

# Access logs would include search queries; the app logs only non-/api route, status and time.
logging.getLogger("uvicorn.access").disabled = True
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
access_logger = logging.getLogger("tgwrapped.access")


class ConfigFlags(BaseModel):
    model_config = ConfigDict(extra="forbid")

    soundtrack: bool = False
    serverNlp: bool = False
    links: bool = False


class SearchItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    artist: str
    preview: str


class SearchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[SearchItem]


class TrackResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    artist: str
    preview: str | None


def load_flags() -> ConfigFlags:
    path = Path(os.environ.get("FLAGS_PATH", DEFAULT_FLAGS_PATH))
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return ConfigFlags()
    return ConfigFlags.model_validate(raw)


def _error_response(
    status_code: int, code: str, headers: dict[str, str] | None = None
) -> JSONResponse:
    return JSONResponse({"error": code}, status_code=status_code, headers=headers)


def _valid_query(raw: str | None) -> str | None:
    if raw is None:
        return None
    query = raw.strip()
    if not query or len(query) > QUERY_MAX_LENGTH:
        return None
    return query


def _is_track_id(value: str) -> bool:
    return (
        bool(value)
        and len(value) <= TRACK_ID_MAX_LENGTH
        and value.isascii()
        and value.isdigit()
    )


def _soundtrack_enabled() -> bool:
    try:
        return load_flags().soundtrack
    except (OSError, ValueError):
        return False


def _parse_ip(raw: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    candidate = raw.strip()
    if candidate.startswith("[") and "]" in candidate:
        candidate = candidate[1 : candidate.index("]")]
    try:
        return ipaddress.ip_address(candidate)
    except ValueError:
        return None


def _trusted_networks() -> tuple[
    ipaddress.IPv4Network | ipaddress.IPv6Network, ...
]:
    raw = os.environ.get("TRUSTED_PROXIES")
    if raw is None:
        raw = DEFAULT_TRUSTED_PROXIES
    networks: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            networks.append(ipaddress.ip_network(part, strict=False))
        except ValueError:
            continue
    return tuple(networks)


def _is_trusted(
    address: ipaddress.IPv4Address | ipaddress.IPv6Address,
    networks: tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...],
) -> bool:
    return any(address in network for network in networks)


def _client_ip(request: Request) -> str:
    peer_host = request.client.host if request.client else "unknown"
    peer = _parse_ip(peer_host)
    if peer is None:
        return peer_host
    networks = _trusted_networks()
    if not _is_trusted(peer, networks):
        return str(peer)
    forwarded = ",".join(request.headers.getlist("x-forwarded-for"))
    for part in reversed(forwarded.split(",")):
        candidate = _parse_ip(part)
        if candidate is None or _is_trusted(candidate, networks):
            continue
        return str(candidate)
    return str(peer)


def _env_positive_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return value if value > 0 else default


def create_app(
    *,
    deezer: DeezerClient | None = None,
    search_limiter: SearchRateLimiter | None = None,
    track_limiter: SearchRateLimiter | None = None,
) -> FastAPI:
    application = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    application.state.deezer = deezer or DeezerClient()
    application.state.search_limiter = search_limiter or SearchRateLimiter(
        limit=SEARCH_RATE_LIMIT
    )
    application.state.track_limiter = track_limiter or SearchRateLimiter(
        limit=_env_positive_int("TRACK_RATE_LIMIT", TRACK_RATE_LIMIT)
    )

    @application.middleware("http")
    async def access_and_headers(request: Request, call_next):
        started = time.perf_counter()
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        else:
            access_logger.info(
                "%s %s %s %.1fms",
                request.method,
                path,
                response.status_code,
                (time.perf_counter() - started) * 1000,
            )
        return response

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        return _error_response(422, "invalid_request")

    @application.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(
            exc.status_code, "http_error"
        )
        return _error_response(exc.status_code, code, headers=exc.headers)

    @application.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        return _error_response(500, "internal_error")

    @application.get("/api/config", response_model=ConfigFlags)
    def get_config() -> ConfigFlags:
        return load_flags()

    @application.get("/api/search", response_model=SearchResponse)
    def search_tracks(request: Request, q: str | None = None):
        if not _soundtrack_enabled():
            return _error_response(503, "soundtrack_disabled")
        query = _valid_query(q)
        if query is None:
            return _error_response(422, "invalid_query")
        allowed, retry_after = request.app.state.search_limiter.check(
            _client_ip(request)
        )
        if not allowed:
            return _error_response(
                429, "rate_limited", headers={"Retry-After": str(retry_after)}
            )
        try:
            items = request.app.state.deezer.search_tracks(query)
        except DeezerUpstreamError:
            return _error_response(502, "upstream_error")
        return SearchResponse(items=[SearchItem(**item) for item in items])

    @application.get("/api/track/{track_id}", response_model=TrackResponse)
    def get_track(track_id: str, request: Request):
        if not _soundtrack_enabled():
            return _error_response(503, "soundtrack_disabled")
        if not _is_track_id(track_id):
            return _error_response(422, "invalid_id")
        allowed, retry_after = request.app.state.track_limiter.check(
            _client_ip(request)
        )
        if not allowed:
            return _error_response(
                429, "rate_limited", headers={"Retry-After": str(retry_after)}
            )
        try:
            track = request.app.state.deezer.get_track(track_id)
        except DeezerNotFoundError:
            return _error_response(404, "not_found")
        except DeezerUpstreamError:
            return _error_response(502, "upstream_error")
        return TrackResponse(**track)

    return application


app = create_app()
