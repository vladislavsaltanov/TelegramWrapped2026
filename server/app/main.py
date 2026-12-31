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
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.ai_queue import AiQueueLimitError, AiQueueManager, is_valid_job_id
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
from app.nlp_models import score_texts

DEFAULT_FLAGS_PATH = Path(__file__).resolve().parents[2] / "flags.json"
QUERY_MAX_LENGTH = 100
SEARCH_RATE_LIMIT = 30
TRACK_RATE_LIMIT = 60
LINK_MAX_BYTES = 204800
LINK_CREATES_PER_HOUR = 10
LINK_TTL_DAYS = 7
LINK_MAX_STORAGE_BYTES = 64 * 1024 * 1024
LINK_MAX_ENTRIES = 1000
AI_JOB_MAX_BODY_BYTES = 8 * 1024 * 1024
AI_CREATE_RATE_LIMIT = 30
AI_QUEUE_MAX = 20
AI_CPU_LOAD_MAX = 85.0
AI_RAM_LOAD_MAX = 85.0
AI_QUEUE_TTL_SECONDS = 900.0
AI_RESULT_TTL_SECONDS = 120.0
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
logging.getLogger("httpx2").setLevel(logging.WARNING)
logging.getLogger("httpcore2").setLevel(logging.WARNING)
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
    version: str = ""


class SearchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[SearchItem]


class TrackResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    artist: str
    preview: str | None
    version: str | None = None


class CreateLinkResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    deleteToken: str
    expiresAt: str


class AiJobItemModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    i: int = Field(ge=0, le=99999)
    text: str = Field(min_length=1, max_length=4096)
    author: str | None = Field(
        default=None, min_length=1, max_length=256, pattern=r"^[A-Za-z0-9_-]+$"
    )


class AiJobCreateModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[AiJobItemModel] = Field(min_length=1, max_length=5000)

    @model_validator(mode="after")
    def check_unique_indices(self) -> "AiJobCreateModel":
        indices = [item.i for item in self.items]
        if len(set(indices)) != len(indices):
            raise ValueError("duplicate item index")
        return self


class AiJobCreateResponseModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    token: str
    position: int
    state: str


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


def _server_nlp_enabled() -> bool:
    try:
        return load_flags().serverNlp
    except (OSError, ValueError):
        return False


def _env_positive_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        value = float(raw)
    except ValueError:
        return default
    return value if value > 0 else default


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


def _host_tuple(host_header: str, scheme: str) -> tuple[str, int | None] | None:
    try:
        parsed = urlsplit(f"//{host_header.strip()}")
        if not parsed.hostname:
            return None
        default_port = 443 if scheme == "https" else 80
        return (parsed.hostname.lower(), parsed.port or default_port)
    except ValueError:
        return None


def _is_allowed_origin(origin: str, host_header: str) -> bool:
    cleaned = origin.strip().rstrip("/").lower()
    if not cleaned:
        return False
    allowed_raw = os.environ.get("ALLOWED_ORIGINS", "")
    allowed_set = {
        item.strip().rstrip("/").lower()
        for item in allowed_raw.split(",")
        if item.strip()
    }
    if cleaned in allowed_set:
        return True
    try:
        parsed = urlsplit(origin.strip())
    except ValueError:
        return False
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https") or not parsed.hostname or not host_header:
        return False
    default_port = 443 if scheme == "https" else 80
    origin_tuple = (parsed.hostname.lower(), parsed.port or default_port)
    expected = _host_tuple(host_header, scheme)
    return expected is not None and origin_tuple == expected


def _csrf_rejected(request: Request) -> bool:
    """Block cross-site browser POST/DELETE (CSRF against queue & link limits).

    Cross-origin simple `no-cors` POSTs (e.g. text/plain form/fetch CSRF) are
    blocked by Sec-Fetch-Site: cross-site or mismatched Origin before any rate
    limiter is consumed. /api/ai/jobs additionally requires application/json,
    which forces a CORS preflight cross-origin.
    """
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return False
    if not request.url.path.startswith("/api"):
        return False
    fetch_site = (request.headers.get("sec-fetch-site") or "").strip().lower()
    if fetch_site == "cross-site":
        return True
    origin = request.headers.get("origin")
    if origin is None:
        return False
    if origin.strip().lower() in ("", "null"):
        return True
    host_header = request.headers.get("host") or ""
    if _is_allowed_origin(origin, host_header):
        return False
    # Behind a trusted reverse proxy that rewrites Host, also accept the
    # original forwarded host (Caddy passes Host unchanged anyway).
    peer = _parse_ip(request.client.host) if request.client else None
    if peer is not None and _is_trusted(peer, _trusted_networks()):
        forwarded_host = (request.headers.get("x-forwarded-host") or "").split(",")[0]
        forwarded_host = forwarded_host.strip()
        if forwarded_host:
            scheme = (
                (request.headers.get("x-forwarded-proto") or "https")
                .split(",")[0]
                .strip()
                .lower()
            )
            parsed = urlsplit(origin.strip())
            if scheme in ("http", "https") and parsed.scheme.lower() == scheme:
                if _is_allowed_origin(origin, forwarded_host):
                    return False
    return True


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
    ai_queue: AiQueueManager | None = None,
    ai_create_limiter: SearchRateLimiter | None = None,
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
    application.state.ai_queue = ai_queue or AiQueueManager(
        score_batch=score_texts,
        max_queued=_env_positive_int("AI_QUEUE_MAX", AI_QUEUE_MAX),
        cpu_load_max=_env_positive_float("AI_CPU_LOAD_MAX", AI_CPU_LOAD_MAX),
        ram_load_max=_env_positive_float("AI_RAM_LOAD_MAX", AI_RAM_LOAD_MAX),
        queue_ttl_seconds=_env_positive_float("AI_QUEUE_TTL_SECONDS", AI_QUEUE_TTL_SECONDS),
        result_ttl_seconds=_env_positive_float("AI_RESULT_TTL_SECONDS", AI_RESULT_TTL_SECONDS),
    )
    application.state.ai_create_limiter = ai_create_limiter or SearchRateLimiter(
        limit=_env_positive_int("AI_CREATE_RATE_LIMIT", AI_CREATE_RATE_LIMIT),
        window_seconds=60.0,
    )

    @application.middleware("http")
    async def access_and_headers(request: Request, call_next):
        started = time.perf_counter()
        path = request.url.path
        if _csrf_rejected(request):
            response = _error_response(403, "forbidden_origin")
            response.headers["Cache-Control"] = "no-store"
            return response
        response = await call_next(request)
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

    # --- Server System 1 NLP: strict global FIFO queue (no unqueued bypass) ---

    @application.post(
        "/api/ai/jobs",
        response_model=AiJobCreateResponseModel,
        response_model_exclude_none=True,
    )
    async def create_ai_job(request: Request):
        if not _server_nlp_enabled():
            return _error_response(503, "nlp_disabled")
        ip = _client_ip(request)
        allowed, retry_after = request.app.state.ai_create_limiter.check(ip)
        if not allowed:
            return _error_response(
                429, "rate_limited", headers={"Retry-After": str(retry_after)}
            )
        max_bytes = _env_positive_int("AI_JOB_MAX_BODY_BYTES", AI_JOB_MAX_BODY_BYTES)
        body = await _read_limited_body(request, max_bytes)
        if body is None:
            return _error_response(413, "payload_too_large")
        content_type = (
            (request.headers.get("content-type") or "")
            .split(";", 1)[0]
            .strip()
            .lower()
        )
        if content_type != "application/json":
            return _error_response(415, "unsupported_media_type")
        if not body:
            return _error_response(422, "empty_body")
        try:
            payload = AiJobCreateModel.model_validate_json(body)
        except (ValidationError, ValueError):
            return _error_response(422, "invalid_request")
        manager: AiQueueManager = request.app.state.ai_queue
        try:
            job_id, token, position, state = manager.submit(payload.items, ip)
        except AiQueueLimitError as exc:
            return _error_response(
                429, exc.code, headers={"Retry-After": str(exc.retry_after)}
            )
        return AiJobCreateResponseModel(
            id=job_id, token=token, position=position, state=state
        )

    @application.get("/api/ai/jobs/{job_id}")
    def get_ai_job(job_id: str, request: Request):
        if not _server_nlp_enabled():
            return _error_response(503, "nlp_disabled")
        if not is_valid_job_id(job_id):
            return _error_response(422, "invalid_id")
        manager: AiQueueManager = request.app.state.ai_queue
        if not manager.authenticate(job_id, request.headers.get("x-job-token")):
            return _error_response(404, "not_found")
        status = manager.get_status(job_id)
        if status is None:
            return _error_response(404, "not_found")
        return JSONResponse(status, headers={"Cache-Control": "no-store"})

    @application.get("/api/ai/jobs/{job_id}/events")
    async def stream_ai_job(job_id: str, request: Request, after: str | None = None):
        if not _server_nlp_enabled():
            return _error_response(503, "nlp_disabled")
        if not is_valid_job_id(job_id):
            return _error_response(422, "invalid_id")
        after_idx = 0
        if after is not None:
            try:
                after_idx = int(after)
            except ValueError:
                return _error_response(422, "invalid_query")
            if after_idx < 0 or after_idx > 10_000_000:
                return _error_response(422, "invalid_query")
        manager: AiQueueManager = request.app.state.ai_queue
        if not manager.authenticate(job_id, request.headers.get("x-job-token")):
            return _error_response(404, "not_found")
        return StreamingResponse(
            manager.stream_events(job_id, after=after_idx),
            media_type="application/x-ndjson",
            headers={
                "Cache-Control": "no-store",
                "X-Accel-Buffering": "no",
            },
        )

    @application.delete("/api/ai/jobs/{job_id}")
    def cancel_ai_job(job_id: str, request: Request):
        if not _server_nlp_enabled():
            return _error_response(503, "nlp_disabled")
        if not is_valid_job_id(job_id):
            return _error_response(422, "invalid_id")
        manager: AiQueueManager = request.app.state.ai_queue
        if not manager.authenticate(job_id, request.headers.get("x-job-token")):
            return _error_response(404, "not_found")
        manager.cancel(job_id)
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
