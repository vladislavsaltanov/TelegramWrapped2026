from __future__ import annotations

import math
import threading
import time
from collections import deque
from typing import Callable


class DeezerRateLimiter:
    """Global sliding-window limiter shared by every outbound Deezer request."""

    def __init__(
        self,
        max_requests: int = 40,
        window_seconds: float = 5.0,
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._max_requests = max_requests
        self._window = window_seconds
        self._clock = clock
        self._sleep = sleep
        self._timestamps: deque[float] = deque()
        self._lock = threading.Lock()

    def acquire(self) -> None:
        while True:
            with self._lock:
                now = self._clock()
                cutoff = now - self._window
                while self._timestamps and self._timestamps[0] <= cutoff:
                    self._timestamps.popleft()
                if len(self._timestamps) < self._max_requests:
                    self._timestamps.append(now)
                    return
                wait_seconds = self._timestamps[0] + self._window - now
            self._sleep(wait_seconds)


class SearchRateLimiter:
    """In-memory per-IP search limiter; buckets are dropped once stale."""

    def __init__(
        self,
        limit: int = 30,
        window_seconds: float = 60.0,
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._limit = limit
        self._window = window_seconds
        self._clock = clock
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, ip: str) -> tuple[bool, int]:
        now = self._clock()
        cutoff = now - self._window
        with self._lock:
            self._prune(cutoff)
            bucket = self._buckets.get(ip)
            if bucket is None:
                bucket = deque()
                self._buckets[ip] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._limit:
                retry_after = max(1, math.ceil(bucket[0] + self._window - now))
                return False, retry_after
            bucket.append(now)
            return True, 0

    def _prune(self, cutoff: float) -> None:
        stale = [ip for ip, bucket in self._buckets.items() if not bucket or bucket[-1] <= cutoff]
        for ip in stale:
            del self._buckets[ip]
