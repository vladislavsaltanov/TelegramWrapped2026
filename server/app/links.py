from __future__ import annotations

import hashlib
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterator

LINK_ID_RE = re.compile(r"[0-9a-f]{32}")
DELETE_TOKEN_BYTES = 32
DEFAULT_LINKS_DB_PATH = "/data/links.sqlite3"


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


class StorageFullError(Exception):
    """Link store reached its global byte or entry ceiling."""


class LinkStore:
    """SQLite ciphertext store with lazy expiry; only ciphertext, token hash and expiry."""

    def __init__(
        self,
        path: str | Path | None = None,
        *,
        max_bytes: int = 204800,
        ttl_seconds: int = 7 * 24 * 60 * 60,
        max_total_bytes: int = 64 * 1024 * 1024,
        max_entries: int = 1000,
        clock: Callable[[], float | datetime] = time.time,
    ) -> None:
        self._path = Path(
            path or os.environ.get("LINKS_DB_PATH") or DEFAULT_LINKS_DB_PATH
        )
        self._max_bytes = max_bytes
        self._ttl = ttl_seconds
        self._max_total_bytes = max_total_bytes
        self._max_entries = max_entries
        self._clock = clock
        self._lock = threading.Lock()
        self._schema_ready = False

    @property
    def max_bytes(self) -> int:
        return self._max_bytes

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        # Short-lived connection per operation: safe across FastAPI worker threads.
        self._path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self._path, timeout=5.0, isolation_level=None)
        try:
            connection.execute("PRAGMA busy_timeout=5000")
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA synchronous=NORMAL")
            connection.execute("PRAGMA secure_delete=ON")
            if not self._schema_ready:
                connection.execute(
                    """
                    CREATE TABLE IF NOT EXISTS links (
                        id TEXT PRIMARY KEY,
                        ciphertext BLOB NOT NULL,
                        token_hash TEXT NOT NULL,
                        expires_at INTEGER NOT NULL
                    )
                    """
                )
                connection.execute(
                    "CREATE INDEX IF NOT EXISTS links_expires_at ON links(expires_at)"
                )
                self._schema_ready = True
            yield connection
        finally:
            connection.close()

    @staticmethod
    def _purge(connection: sqlite3.Connection, now: float) -> None:
        connection.execute("DELETE FROM links WHERE expires_at <= ?", (now,))

    def create(self, ciphertext: bytes) -> CreatedLink:
        if not ciphertext or len(ciphertext) > self._max_bytes:
            raise ValueError("ciphertext size out of range")
        with self._lock, self._connect() as connection:
            now = timestamp_seconds(self._clock())
            connection.execute("BEGIN IMMEDIATE")
            try:
                self._purge(connection, now)
                count = connection.execute("SELECT COUNT(*) FROM links").fetchone()[0]
                total_bytes = connection.execute(
                    "SELECT COALESCE(SUM(LENGTH(ciphertext)), 0) FROM links"
                ).fetchone()[0]
                if (
                    count >= self._max_entries
                    or total_bytes + len(ciphertext) > self._max_total_bytes
                ):
                    raise StorageFullError
                link_id = secrets.token_hex(16)
                while connection.execute(
                    "SELECT 1 FROM links WHERE id = ?", (link_id,)
                ).fetchone():
                    link_id = secrets.token_hex(16)
                delete_token = secrets.token_urlsafe(DELETE_TOKEN_BYTES)
                expires_at = int(now) + self._ttl
                connection.execute(
                    "INSERT INTO links (id, ciphertext, token_hash, expires_at)"
                    " VALUES (?, ?, ?, ?)",
                    (
                        link_id,
                        sqlite3.Binary(bytes(ciphertext)),
                        hashlib.sha256(delete_token.encode("utf-8")).hexdigest(),
                        expires_at,
                    ),
                )
                connection.execute("COMMIT")
            except BaseException:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise
            return CreatedLink(
                id=link_id,
                delete_token=delete_token,
                expires_at=_iso_utc(expires_at),
            )

    def get(self, link_id: str) -> bytes | None:
        with self._lock, self._connect() as connection:
            self._purge(connection, timestamp_seconds(self._clock()))
            row = connection.execute(
                "SELECT ciphertext FROM links WHERE id = ?", (link_id,)
            ).fetchone()
            return bytes(row[0]) if row is not None else None

    def delete(self, link_id: str, token: str | None) -> bool:
        with self._lock, self._connect() as connection:
            self._purge(connection, timestamp_seconds(self._clock()))
            row = connection.execute(
                "SELECT token_hash FROM links WHERE id = ?", (link_id,)
            ).fetchone()
            if row is None or not token:
                return False
            candidate_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
            if not secrets.compare_digest(row[0], candidate_hash):
                return False
            connection.execute("DELETE FROM links WHERE id = ?", (link_id,))
            return True
