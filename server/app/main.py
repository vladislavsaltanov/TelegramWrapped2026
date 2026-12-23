from __future__ import annotations

import ipaddress
import json
import logging
import os
import time
from contextlib import aclosing
from datetime import datetime
from pathlib import Path
from typing import Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.deezer import (
    TRACK_ID_MAX_LENGTH,
    DeezerClient,
    DeezerNotFoundError,
    DeezerUpstreamError,
)
from app.limits import SearchRateLimiter
from app.links import (
    DEFAULT_LINKS_DB_PATH,
    LinkStore,
    StorageFullError,
    is_valid_link_id,
    timestamp_seconds,
)

DEFAULT_FLAGS_PATH = Path(__file__).resolve().parents[2] / "flags.json"
QUERY_MAX_LENGTH = 100
SEARCH_RATE_LIMIT = 30
TRACK_RATE_LIMIT = 60
LINK_MAX_BYTES = 204800
LINK_CREATES_PER_HOUR = 10
LINK_TTL_DAYS = 7
LINK_MAX_STORAGE_BYTES = 64 * 1024 * 1024
LINK_MAX_ENTRIES = 1000
DEFAULT_TRUSTED_PROXIES = "127.0.0.1,::1"


class SpaStaticFiles(StaticFiles):
    """Serves the built SPA with an index.html fallback for client routes like /w/<id>."""

    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            request_path = str(scope.get("path", "")).lstrip("/")
            if (
                exc.status_code == 404
                and scope.get("method") in ("GET", "HEAD")
                and not request_path.startswith("api/")
                and "." not in Path(request_path).name
            ):
                return await super().get_response("index.html", scope)
            raise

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


class CreateLinkResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    deleteToken: str
    expiresAt: str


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


def _links_enabled() -> bool:
    try:
        return load_flags().links
    except (OSError, ValueError):
        return False


async def _read_limited_body(request: Request, max_bytes: int) -> bytes | None:
    declared = request.headers.get("content-length")
    if declared is not None:
        try:
            if int(declared) > max_bytes:
                return None
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async with aclosing(request.stream()) as stream:
        async for chunk in stream:
            if not chunk:
                continue
            total += len(chunk)
            if total > max_bytes:
                return None
            chunks.append(chunk)
    return b"".join(chunks)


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
    link_store: LinkStore | None = None,
    link_limiter: SearchRateLimiter | None = None,
    now: Callable[[], float | datetime] | float | datetime | None = None,
) -> FastAPI:
    if now is None:
        link_clock: Callable[[], float] = time.time
        link_limiter_clock: Callable[[], float] = time.monotonic
    elif callable(now):
        def link_clock() -> float:
            return timestamp_seconds(now())

        link_limiter_clock = link_clock
    else:
        fixed_now = timestamp_seconds(now)

        def link_clock() -> float:
            return fixed_now

        link_limiter_clock = link_clock

    link_ttl_days = _env_positive_int("LINK_TTL_DAYS", LINK_TTL_DAYS)
    application = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    application.state.deezer = deezer or DeezerClient()
    application.state.search_limiter = search_limiter or SearchRateLimiter(
        limit=SEARCH_RATE_LIMIT
    )
    application.state.track_limiter = track_limiter or SearchRateLimiter(
        limit=_env_positive_int("TRACK_RATE_LIMIT", TRACK_RATE_LIMIT)
    )
    application.state.link_store = link_store or LinkStore(
        os.environ.get("LINKS_DB_PATH") or DEFAULT_LINKS_DB_PATH,
        max_bytes=_env_positive_int("LINK_MAX_BYTES", LINK_MAX_BYTES),
        ttl_seconds=link_ttl_days * 24 * 60 * 60,
        max_total_bytes=_env_positive_int(
            "LINK_MAX_STORAGE_BYTES", LINK_MAX_STORAGE_BYTES
        ),
        max_entries=_env_positive_int("LINK_MAX_ENTRIES", LINK_MAX_ENTRIES),
        clock=link_clock,
    )
    application.state.link_limiter = link_limiter or SearchRateLimiter(
        limit=_env_positive_int("LINK_CREATES_PER_HOUR", LINK_CREATES_PER_HOUR),
        window_seconds=3600.0,
        clock=link_limiter_clock,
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

    @application.post("/api/w", response_model=CreateLinkResponse)
    async def create_link(request: Request):
        if not _links_enabled():
            return _error_response(503, "links_disabled")
        allowed, retry_after = request.app.state.link_limiter.check(
            _client_ip(request)
        )
        if not allowed:
            return _error_response(
                429, "rate_limited", headers={"Retry-After": str(retry_after)}
            )
        store: LinkStore = request.app.state.link_store
        body = await _read_limited_body(request, store.max_bytes)
        if body is None:
            return _error_response(413, "payload_too_large")
        if not body:
            return _error_response(422, "empty_body")
        try:
            created = store.create(body)
        except StorageFullError:
            return _error_response(507, "storage_full")
        return CreateLinkResponse(
            id=created.id,
            deleteToken=created.delete_token,
            expiresAt=created.expires_at,
        )

    @application.get("/api/w/{link_id}")
    def get_link(link_id: str, request: Request):
        if not _links_enabled():
            return _error_response(503, "links_disabled")
        if not is_valid_link_id(link_id):
            return _error_response(422, "invalid_id")
        ciphertext = request.app.state.link_store.get(link_id)
        if ciphertext is None:
            return _error_response(404, "not_found")
        return Response(
            content=ciphertext,
            media_type="application/octet-stream",
            headers={"Cache-Control": "no-store"},
        )

    @application.delete("/api/w/{link_id}")
    def delete_link(link_id: str, request: Request):
        if not _links_enabled():
            return _error_response(503, "links_disabled")
        if not is_valid_link_id(link_id):
            return _error_response(422, "invalid_id")
        deleted = request.app.state.link_store.delete(
            link_id, request.headers.get("x-delete-token")
        )
        if not deleted:
            return _error_response(404, "not_found")
        return Response(status_code=204)

    static_dir = Path(
        os.environ.get(
            "STATIC_DIR",
            str(Path(__file__).resolve().parents[2] / "web" / "dist"),
        )
    )
    if (static_dir / "index.html").is_file():
        application.mount(
            "/", SpaStaticFiles(directory=str(static_dir), html=True), name="static"
        )

    return application


app = create_app()
