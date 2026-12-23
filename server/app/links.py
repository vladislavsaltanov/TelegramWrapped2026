from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable

LINK_ID_RE = re.compile(r"[0-9a-f]{32}")
DELETE_TOKEN_BYTES = 32


def is_valid_link_id(value: str) -> bool:
    return LINK_ID_RE.fullmatch(value) is not None


def timestamp_seconds(value: float | datetime) -> float:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.timestamp()
    return float(value)


def _iso_utc(seconds: float) -> str:
    return datetime.fromtimestamp(seconds, tz=timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


@dataclass(frozen=True)
class CreatedLink:
    id: str
    delete_token: str
    expires_at: str


@dataclass
class _LinkEntry:
    ciphertext: bytes
    token_hash: str
    expires_at: int


class StorageFullError(Exception):
    """In-memory link store reached its global byte or entry ceiling."""


class LinkStore:
    """In-memory ciphertext store with lazy expiry; never writes to disk."""

    def __init__(
        self,
        *,
        max_bytes: int = 204800,
        ttl_seconds: int = 7 * 24 * 60 * 60,
        max_total_bytes: int = 64 * 1024 * 1024,
        max_entries: int = 1000,
        clock: Callable[[], float | datetime] = time.time,
    ) -> None:
        self._max_bytes = max_bytes
        self._ttl = ttl_seconds
        self._max_total_bytes = max_total_bytes
        self._max_entries = max_entries
        self._clock = clock
        self._entries: dict[str, _LinkEntry] = {}
        self._total_bytes = 0
        self._lock = threading.Lock()

    @property
    def max_bytes(self) -> int:
        return self._max_bytes

    def create(self, ciphertext: bytes) -> CreatedLink:
        if not ciphertext or len(ciphertext) > self._max_bytes:
            raise ValueError("ciphertext size out of range")
        with self._lock:
            now = timestamp_seconds(self._clock())
            self._purge(now)
            if (
                len(self._entries) >= self._max_entries
                or self._total_bytes + len(ciphertext) > self._max_total_bytes
            ):
                raise StorageFullError
            link_id = secrets.token_hex(16)
            while link_id in self._entries:
                link_id = secrets.token_hex(16)
            delete_token = secrets.token_urlsafe(DELETE_TOKEN_BYTES)
            expires_at = int(now) + self._ttl
            self._entries[link_id] = _LinkEntry(
                ciphertext=bytes(ciphertext),
                token_hash=hashlib.sha256(
                    delete_token.encode("utf-8")
                ).hexdigest(),
                expires_at=expires_at,
            )
            self._total_bytes += len(ciphertext)
            return CreatedLink(
                id=link_id,
                delete_token=delete_token,
                expires_at=_iso_utc(expires_at),
            )

    def get(self, link_id: str) -> bytes | None:
        with self._lock:
            self._purge(timestamp_seconds(self._clock()))
            entry = self._entries.get(link_id)
            return entry.ciphertext if entry is not None else None

    def delete(self, link_id: str, token: str | None) -> bool:
        with self._lock:
            self._purge(timestamp_seconds(self._clock()))
            entry = self._entries.get(link_id)
            if entry is None or not token:
                return False
            candidate_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
            if not secrets.compare_digest(entry.token_hash, candidate_hash):
                return False
            del self._entries[link_id]
            self._total_bytes -= len(entry.ciphertext)
            return True

    def _purge(self, now: float) -> None:
        expired = [
            link_id
            for link_id, entry in self._entries.items()
            if entry.expires_at <= now
        ]
        for link_id in expired:
            self._total_bytes -= len(self._entries.pop(link_id).ciphertext)
