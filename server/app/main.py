from __future__ import annotations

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
    DeezerClient,
    DeezerNotFoundError,
    DeezerUpstreamError,
)
from app.limits import SearchRateLimiter

DEFAULT_FLAGS_PATH = Path(__file__).resolve().parents[2] / "flags.json"
QUERY_MAX_LENGTH = 100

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
    return bool(value) and value.isascii() and value.isdigit()


def _soundtrack_enabled() -> bool:
    try:
        return load_flags().soundtrack
    except (OSError, ValueError):
        return False


def create_app(
    *,
    deezer: DeezerClient | None = None,
    search_limiter: SearchRateLimiter | None = None,
) -> FastAPI:
    application = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    application.state.deezer = deezer or DeezerClient()
    application.state.search_limiter = search_limiter or SearchRateLimiter()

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
        client_ip = request.client.host if request.client else "unknown"
        allowed, retry_after = request.app.state.search_limiter.check(client_ip)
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
        try:
            track = request.app.state.deezer.get_track(track_id)
        except DeezerNotFoundError:
            return _error_response(404, "not_found")
        except DeezerUpstreamError:
            return _error_response(502, "upstream_error")
        return TrackResponse(**track)

    return application


app = create_app()
