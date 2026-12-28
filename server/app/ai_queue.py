"""Global strict-FIFO queue for server-side System 1 NLP jobs.

Design rules:
- One AI job runs at a time, end to end. Two users' pipelines never interleave,
  not even between micro-batches.
- The next job is admitted from the head of the queue only when no job is
  running AND system CPU and RAM usage are below configured thresholds.
  Otherwise the job stays queued with an explicit reason (busy / cpu_load /
  ram_load).
- Everything lives in RAM only (never SQLite, never files). Input texts of a
  micro-batch are wiped right after inference, and the whole input list is
  dropped as soon as the job reaches a terminal state.
- Auth: 256-bit random token in X-Job-Token; server stores only SHA-256 and
  compares with secrets.compare_digest. Unknown id and wrong token both fail
  indistinguishably.
- Worker runs in a dedicated daemon thread (not on a request's event loop), so
  it survives across independent HTTP requests and TestClient portals.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Callable

from app.system_load import LoadMonitor, LoadSnapshot, SystemLoadMonitor

logger = logging.getLogger("tgwrapped.ai_queue")

JOB_ID_RE = re.compile(r"^[0-9a-f]{32}$")
TERMINAL_STATES = frozenset({"done", "error", "cancelled"})

ScoreBatchFn = Callable[[list[str]], list[dict[str, float]]]


class AiQueueLimitError(Exception):
    def __init__(self, code: str, retry_after: int) -> None:
        super().__init__(code)
        self.code = code
        self.retry_after = max(1, int(retry_after))


@dataclass
class _Job:
    id: str
    token_hash: str
    ip: str
    items: list[Any]
    total: int
    created_at: float
    state: str = "queued"
    started_at: float | None = None
    finished_at: float | None = None
    processed: int = 0
    cancel_event: threading.Event = field(default_factory=threading.Event)
    error: str | None = None
    results: list[dict[str, Any]] = field(default_factory=list)


def is_valid_job_id(value: str) -> bool:
    return bool(JOB_ID_RE.match(value))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class AiQueueManager:
    def __init__(
        self,
        *,
        score_batch: ScoreBatchFn,
        load_monitor: LoadMonitor | None = None,
        max_queued: int = 20,
        cpu_load_max: float = 85.0,
        ram_load_max: float = 85.0,
        queue_ttl_seconds: float = 900.0,
        result_ttl_seconds: float = 120.0,
        micro_batch_size: int = 32,
        poll_interval_seconds: float = 0.25,
        stream_poll_seconds: float = 0.2,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._score_batch = score_batch
        self._load_monitor = load_monitor or SystemLoadMonitor()
        self.max_queued = max(1, int(max_queued))
        self.cpu_load_max = float(cpu_load_max)
        self.ram_load_max = float(ram_load_max)
        self.queue_ttl_seconds = float(queue_ttl_seconds)
        self.result_ttl_seconds = float(result_ttl_seconds)
        self.micro_batch_size = max(1, min(64, int(micro_batch_size)))
        self.poll_interval_seconds = max(0.02, float(poll_interval_seconds))
        self.stream_poll_seconds = max(0.05, float(stream_poll_seconds))
        self._clock = clock

        self._cond = threading.Condition(threading.RLock())
        self._jobs: dict[str, _Job] = {}
        self._queue: deque[str] = deque()
        self._active_by_ip: dict[str, str] = {}
        self._running_id: str | None = None
        self._worker: threading.Thread | None = None
        self._closed = False
        # Fail-closed until the first successful load sample arrives.
        self._load = LoadSnapshot(100.0, 100.0)
        self._load_at_real = float("-inf")

    # ------------------------------------------------------------------
    # Public API (thread-safe, loop-independent)
    # ------------------------------------------------------------------

    def submit(self, items: list[Any], ip: str) -> tuple[str, str, int, str]:
        """Enqueue a whole user job. Returns (job_id, plaintext_token_once, position, state)."""
        if not items:
            raise ValueError("empty job")
        self._refresh_load(force=False)
        with self._cond:
            if self._closed:
                raise AiQueueLimitError("queue_closed", 60)
            now = self._clock()
            self._cleanup_locked(now)
            active_id = self._active_by_ip.get(ip)
            if active_id is not None:
                active = self._jobs.get(active_id)
                if active is not None and active.state not in TERMINAL_STATES:
                    ahead = self._ahead_count_locked(active)
                    raise AiQueueLimitError("ip_busy", min(60, max(2, ahead * 5)))
            if len(self._queue) >= self.max_queued:
                raise AiQueueLimitError("queue_full", 10)

            job_id = secrets.token_hex(16)
            token = secrets.token_urlsafe(32)
            job = _Job(
                id=job_id,
                token_hash=_token_hash(token),
                ip=ip,
                items=list(items),
                total=len(items),
                created_at=now,
            )
            self._jobs[job_id] = job
            self._queue.append(job_id)
            self._active_by_ip[ip] = job_id
            position = self._position_in_queue_locked(job_id) + (
                1 if self._running_id is not None else 0
            )
            self._ensure_worker_locked()
            self._cond.notify_all()
            return job_id, token, position, job.state

    def authenticate(self, job_id: str, token: str | None) -> bool:
        if not is_valid_job_id(job_id) or not token:
            return False
        candidate_hash = _token_hash(token)
        with self._cond:
            job = self._jobs.get(job_id)
            if job is None:
                # Constant-shape work even for unknown ids.
                secrets.compare_digest(candidate_hash, "0" * 64)
                return False
            return secrets.compare_digest(candidate_hash, job.token_hash)

    def get_status(self, job_id: str) -> dict[str, Any] | None:
        self._refresh_load(force=False)
        with self._cond:
            self._cleanup_locked(self._clock())
            job = self._jobs.get(job_id)
            if job is None:
                return None
            return self._status_locked(job)

    def cancel(self, job_id: str) -> None:
        with self._cond:
            job = self._jobs.get(job_id)
            if job is None or job.state in TERMINAL_STATES:
                return
            job.cancel_event.set()
            if job.state == "queued":
                self._finish_locked(job, "cancelled", error=None)
            self._cond.notify_all()

    def stats(self) -> dict[str, int | bool | None]:
        with self._cond:
            return {
                "queued": len(self._queue),
                "running": self._running_id is not None,
                "jobs_in_memory": len(self._jobs),
                "closed": self._closed,
            }

    def shutdown(self, join_timeout: float = 3.0) -> None:
        with self._cond:
            self._closed = True
            for job in list(self._jobs.values()):
                if job.state not in TERMINAL_STATES:
                    job.cancel_event.set()
                    if job.state == "queued":
                        self._finish_locked(job, "cancelled", error=None)
            self._cond.notify_all()
            worker = self._worker
        if worker is not None and worker is not threading.current_thread():
            worker.join(timeout=join_timeout)

    # ------------------------------------------------------------------
    # NDJSON event stream
    # ------------------------------------------------------------------

    async def stream_events(
        self, job_id: str, *, after: int = 0
    ) -> AsyncIterator[str]:
        """Replay buffered results from index `after`, emit status and terminal event."""
        sent = max(0, int(after))
        last_status_key: tuple[Any, ...] | None = None
        last_status_at = 0.0
        started_at = time.monotonic()
        # Upper bound on one HTTP stream: queue TTL + generous processing margin.
        max_stream_seconds = self.queue_ttl_seconds + 1800.0

        while True:
            lines: list[str] = []
            terminal: str | None = None
            with self._cond:
                job = self._jobs.get(job_id)
                if job is None:
                    yield self._ndjson({"type": "error", "error": "not_found"})
                    return
                results = job.results
                if sent < len(results):
                    for ev in results[sent:]:
                        lines.append(self._ndjson(ev))
                    sent = len(results)

                now = self._clock()
                status = self._status_locked(job)
                status_key = (
                    status["state"],
                    status["position"],
                    status.get("reason"),
                    round(status["progress"], 2),
                    round(status["cpuLoad"] / 5),
                    round(status["ramLoad"] / 5),
                )
                if (
                    status["state"] != "queued"
                    or status_key != last_status_key
                    or (now - last_status_at) >= 5.0
                ):
                    lines.insert(0, self._ndjson({"type": "status", **status}))
                    last_status_key = status_key
                    last_status_at = now

                if job.state in TERMINAL_STATES:
                    terminal = job.state
                    error_code = job.error
                    sample_size = job.total

            for line in lines:
                yield line

            if terminal is not None:
                if terminal == "done":
                    yield self._ndjson({"type": "done", "sampleSize": sample_size})
                else:
                    yield self._ndjson(
                        {"type": "error", "error": error_code or ("cancelled" if terminal == "cancelled" else "inference_error")}
                    )
                return

            if time.monotonic() - started_at > max_stream_seconds:
                yield self._ndjson({"type": "error", "error": "stream_timeout"})
                return
            await asyncio.sleep(self.stream_poll_seconds)

    # ------------------------------------------------------------------
    # Worker internals
    # ------------------------------------------------------------------

    def _ensure_worker_locked(self) -> None:
        if self._worker is not None and self._worker.is_alive():
            return
        self._worker = threading.Thread(
            target=self._worker_loop,
            name="tgwrapped-ai-queue",
            daemon=True,
        )
        self._worker.start()

    def _worker_loop(self) -> None:
        while True:
            with self._cond:
                if self._closed:
                    return
                self._cleanup_locked(self._clock())
                job_id = self._queue[0] if (self._running_id is None and self._queue) else None

            self._refresh_load(force=False)

            job_to_run: _Job | None = None
            with self._cond:
                if self._closed:
                    return
                if job_id is not None and self._running_id is None and self._queue:
                    if self._queue[0] != job_id or job_id not in self._jobs:
                        self._cond.notify_all()
                        continue
                    head = self._jobs[job_id]
                    now = self._clock()
                    if head.cancel_event.is_set():
                        self._queue.popleft()
                        self._finish_locked(head, "cancelled", error=None)
                        self._cond.notify_all()
                        continue
                    if now - head.created_at > self.queue_ttl_seconds:
                        self._queue.popleft()
                        self._finish_locked(head, "cancelled", error="queue_timeout")
                        self._cond.notify_all()
                        continue
                    # Load gate: only the head of the queue is checked.
                    cpu = self._load.cpu_percent
                    ram = self._load.ram_percent
                    if ram < self.ram_load_max and cpu < self.cpu_load_max:
                        self._queue.popleft()
                        head.state = "running"
                        head.started_at = now
                        self._running_id = head.id
                        job_to_run = head
                        self._cond.notify_all()

            if job_to_run is not None:
                self._execute_job(job_to_run)
                continue

            with self._cond:
                self._cond.wait(timeout=self.poll_interval_seconds)

    def _execute_job(self, job: _Job) -> None:
        cancelled = False
        failed = False
        try:
            for start in range(0, job.total, self.micro_batch_size):
                if job.cancel_event.is_set():
                    cancelled = True
                    break
                chunk = job.items[start : start + self.micro_batch_size]
                texts = [str(item.text) for item in chunk]
                try:
                    scores_list = self._score_batch(texts)
                finally:
                    # Wipe plaintext strings for this micro-batch regardless of outcome.
                    for item in chunk:
                        item.text = ""
                    texts = [""] * len(texts)

                events: list[dict[str, Any]] = []
                for item, scores in zip(chunk, scores_list):
                    clean_scores = {
                        str(k): float(max(0.0, min(1.0, v))) for k, v in scores.items()
                    }
                    ev: dict[str, Any] = {
                        "type": "result",
                        "i": int(item.i),
                        "scores": clean_scores,
                    }
                    if getattr(item, "author", None):
                        ev["author"] = item.author
                    events.append(ev)

                with self._cond:
                    job.results.extend(events)
                    job.processed = min(job.total, job.processed + len(chunk))
                    self._cond.notify_all()

            if job.cancel_event.is_set():
                cancelled = True
        except Exception as exc:
            # Never log exception messages: they might echo input data.
            logger.error("ai job failed (%s)", type(exc).__name__)
            failed = True

        with self._cond:
            if cancelled:
                self._finish_locked(job, "cancelled", error=None)
            elif failed:
                self._finish_locked(job, "error", error="inference_error")
            else:
                self._finish_locked(job, "done", error=None)
            if self._running_id == job.id:
                self._running_id = None
            self._cond.notify_all()

    def _finish_locked(self, job: _Job, state: str, error: str | None) -> None:
        job.state = state
        job.error = error
        job.finished_at = self._clock()
        # Drop all input texts and author ciphertexts from the input array.
        for item in job.items:
            try:
                item.text = ""
            except Exception:
                pass
        job.items = []
        if self._active_by_ip.get(job.ip) == job.id:
            # Release per-IP slot immediately on terminal state so the client
            # can submit its next sequential batch right away.
            del self._active_by_ip[job.ip]
        try:
            self._queue.remove(job.id)
        except ValueError:
            pass

    def _cleanup_locked(self, now: float) -> None:
        # Expire jobs that waited too long in queue.
        for job_id in list(self._queue):
            job = self._jobs.get(job_id)
            if job is None:
                self._queue.remove(job_id)
                continue
            if now - job.created_at > self.queue_ttl_seconds:
                self._queue.remove(job_id)
                job.cancel_event.set()
                self._finish_locked(job, "cancelled", error="queue_timeout")
        # Drop terminal jobs after the short reconnect window.
        expired = [
            jid
            for jid, job in self._jobs.items()
            if job.state in TERMINAL_STATES
            and job.finished_at is not None
            and now - job.finished_at > self.result_ttl_seconds
        ]
        for jid in expired:
            job = self._jobs.pop(jid, None)
            if job is not None and self._active_by_ip.get(job.ip) == jid:
                del self._active_by_ip[job.ip]

    # ------------------------------------------------------------------
    # Status helpers
    # ------------------------------------------------------------------

    def _status_locked(self, job: _Job) -> dict[str, Any]:
        if job.state == "queued":
            position = self._position_in_queue_locked(job.id) + (
                1 if self._running_id is not None else 0
            )
        else:
            position = 0
        if job.state == "done":
            progress = 1.0
        else:
            progress = round(min(1.0, job.processed / max(1, job.total)), 4)

        reason: str | None = None
        if job.state == "queued":
            if position == 0 and self._running_id is None:
                if self._load.ram_percent >= self.ram_load_max:
                    reason = "ram_load"
                elif self._load.cpu_percent >= self.cpu_load_max:
                    reason = "cpu_load"
            else:
                reason = "busy"

        out: dict[str, Any] = {
            "id": job.id,
            "state": job.state,
            "position": max(0, position),
            "queueLength": len(self._queue),
            "cpuLoad": round(max(0.0, min(100.0, self._load.cpu_percent)), 1),
            "ramLoad": round(max(0.0, min(100.0, self._load.ram_percent)), 1),
            "progress": progress,
        }
        if reason is not None:
            out["reason"] = reason
        if job.error:
            out["error"] = job.error[:64]
        return out

    def _position_in_queue_locked(self, job_id: str) -> int:
        for idx, qid in enumerate(self._queue):
            if qid == job_id:
                return idx
        return 0

    def _ahead_count_locked(self, job: _Job) -> int:
        if job.state == "queued":
            return self._position_in_queue_locked(job.id)
        return 1

    def _refresh_load(self, *, force: bool) -> None:
        # Cache freshness uses real monotonic time (not job TTL clock).
        now_real = time.monotonic()
        with self._cond:
            stale = force or (now_real - self._load_at_real) >= 1.0
        if not stale:
            return
        try:
            snap = self._load_monitor.sample()
        except Exception:
            # Fail-closed: keep the last known load (initially 100/100 so the
            # queue stays gated) instead of pretending the host is idle.
            logger.warning("load monitor sample failed; keeping previous load")
            return
        with self._cond:
            self._load = LoadSnapshot(
                cpu_percent=max(0.0, min(100.0, snap.cpu_percent)),
                ram_percent=max(0.0, min(100.0, snap.ram_percent)),
            )
            self._load_at_real = time.monotonic()
            self._cond.notify_all()

    @staticmethod
    def _ndjson(obj: dict[str, Any]) -> str:
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n"
