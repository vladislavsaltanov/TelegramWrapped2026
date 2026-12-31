from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai_queue import AiQueueManager
from app.limits import SearchRateLimiter
from app.main import create_app
from app.system_load import LoadSnapshot


class FakeLoadMonitor:
    def __init__(self, cpu: float = 10.0, ram: float = 20.0) -> None:
        self.cpu = cpu
        self.ram = ram

    def sample(self) -> LoadSnapshot:
        return LoadSnapshot(self.cpu, self.ram)


class FakeRunner:
    def __init__(self, delay: float = 0.01) -> None:
        self.delay = delay
        self.lock = threading.Lock()
        self.batches: list[list[str]] = []
        self.active_calls = 0
        self.max_concurrent = 0

    def __call__(self, texts: list[str]) -> list[dict[str, float]]:
        with self.lock:
            self.active_calls += 1
            self.max_concurrent = max(self.max_concurrent, self.active_calls)
            self.batches.append(list(texts))
        if self.delay:
            time.sleep(self.delay)
        with self.lock:
            self.active_calls -= 1
        return [{"emo:joy": 0.5, "tilt:friendly": 0.7, "tilt:work": 0.3} for _ in texts]

    def all_texts(self) -> list[str]:
        with self.lock:
            return [t for batch in self.batches for t in batch]


class FakeClock:
    def __init__(self, start: float = 1000.0) -> None:
        self.value = start

    def __call__(self) -> float:
        return self.value

    def advance(self, dt: float) -> None:
        self.value += dt


def make_env(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    manager: AiQueueManager,
    *,
    server_nlp: bool = True,
    create_limit: int = 1000,
) -> tuple[TestClient, Path]:
    flags_path = tmp_path / "flags.json"
    flags_path.write_text(
        json.dumps({"soundtrack": False, "serverNlp": server_nlp, "links": False}),
        encoding="utf-8",
    )
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    app = create_app(
        ai_queue=manager,
        ai_create_limiter=SearchRateLimiter(limit=create_limit, window_seconds=60.0),
    )
    # Deliberately NOT using "with TestClient(app)": queue must work across
    # independent per-request event-loop portals as well as inside lifespan.
    return (
        TestClient(app, raise_server_exceptions=False, client=("127.0.0.1", 50000)),
        tmp_path,
    )


def parse_ndjson(text: str) -> list[dict[str, Any]]:
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def read_stream(
    client: TestClient,
    job_id: str,
    token: str,
    *,
    after: int | None = None,
) -> tuple[int, str, list[dict[str, Any]]]:
    params = {}
    if after is not None:
        params["after"] = str(after)
    with client.stream(
        "GET",
        f"/api/ai/jobs/{job_id}/events",
        params=params,
        headers={"X-Job-Token": token},
    ) as response:
        raw = response.read().decode("utf-8")
    return response.status_code, raw, parse_ndjson(raw)


def read_stream_bounded(
    client: TestClient, job_id: str, token: str, timeout: float = 15.0, after: int | None = None
) -> tuple[int, str, list[dict[str, Any]]]:
    box: dict[str, Any] = {}

    def target() -> None:
        try:
            box["res"] = read_stream(client, job_id, token, after=after)
        except Exception as exc:  # pragma: no cover - diagnostics
            box["err"] = exc

    t = threading.Thread(target=target, daemon=True)
    t.start()
    t.join(timeout=timeout)
    assert not t.is_alive(), "NDJSON stream did not terminate in time"
    if "err" in box:
        raise box["err"]
    return box["res"]


def submit(
    client: TestClient, texts: list[str], *, ip: str = "10.0.0.1", **extra: Any
):
    items = [{"i": idx, "text": t, "author": f"tok{idx}_abc-"} for idx, t in enumerate(texts)]
    for k, v in extra.items():
        if items:
            items[0][k] = v
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/api/ai/jobs", json={"items": items}, headers=headers)


def wait_until(pred, timeout: float = 10.0, step: float = 0.02) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if pred():
            return True
        time.sleep(step)
    return pred()


def test_strict_fifo_order_and_no_interleaving(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.01)
    monitor = FakeLoadMonitor(cpu=5, ram=5)
    manager = AiQueueManager(
        score_batch=runner, load_monitor=monitor, micro_batch_size=4, poll_interval_seconds=0.02
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        jobs = []
        for n in range(4):
            texts = [f"job{n}_msg{m}" for m in range(10)]
            r = submit(client, texts, ip=f"10.0.0.{n + 1}")
            assert r.status_code == 200, r.text
            jobs.append(r.json())

        # Drain via status polling on every job.
        for job_id, token, *_ in [(j["id"], j["token"], 0) for j in jobs]:
            assert wait_until(lambda jid=job_id, t=token: client.get(
                f"/api/ai/jobs/{jid}", headers={"X-Job-Token": t}
            ).json()["state"] == "done")

        processed_texts = runner.all_texts()
        expected = [f"job{n}_msg{m}" for n in range(4) for m in range(10)]
        assert processed_texts == expected
        assert runner.max_concurrent == 1
    finally:
        manager.shutdown()


def test_job_items_keep_i_and_author_echo_and_clamp_scores(tmp_path, monkeypatch):
    def custom_runner(texts: list[str]):
        return [{"emo:joy": 1.4, "tilt:work": -0.5, "tilt:friendly": 0.75} for _ in texts]

    manager = AiQueueManager(score_batch=custom_runner, load_monitor=FakeLoadMonitor())
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        items = [
            {"i": 42, "text": "первая фраза", "author": "abc_DEF-123"},
            {"i": 7, "text": "вторая фраза"},
            {"i": 99999, "text": "третья фраза", "author": "Z" * 100},
        ]
        r = client.post("/api/ai/jobs", json={"items": items})
        assert r.status_code == 200
        body = r.json()
        assert len(body["id"]) == 32 and len(body["token"]) == 43
        code, _, events = read_stream_bounded(client, body["id"], body["token"])
        assert code == 200
        results = [e for e in events if e["type"] == "result"]
        assert [e["i"] for e in results] == [42, 7, 99999]
        assert results[0]["author"] == "abc_DEF-123"
        assert "author" not in results[1]
        assert results[2]["author"] == "Z" * 100
        assert results[0]["scores"] == {"emo:joy": 1.0, "tilt:work": 0.0, "tilt:friendly": 0.75}
        assert events[-1] == {"type": "done", "sampleSize": 3}
    finally:
        manager.shutdown()


def test_cpu_load_gate_holds_head_then_releases(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.01)
    monitor = FakeLoadMonitor(cpu=97.0, ram=30.0)
    manager = AiQueueManager(
        score_batch=runner,
        load_monitor=monitor,
        cpu_load_max=85.0,
        ram_load_max=85.0,
        poll_interval_seconds=0.03,
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r = submit(client, ["привет как дела"] * 5)
        jid, token = r.json()["id"], r.json()["token"]
        time.sleep(0.35)
        st = client.get(f"/api/ai/jobs/{jid}", headers={"X-Job-Token": token}).json()
        assert st["state"] == "queued"
        assert st["reason"] == "cpu_load"
        assert st["cpuLoad"] == 97.0
        assert runner.batches == []

        monitor.cpu = 15.0
        _, _, events = read_stream_bounded(client, jid, token)
        assert events[-1]["type"] == "done"
        assert len(runner.all_texts()) == 5
    finally:
        manager.shutdown()


def test_ram_load_gate_holds_head_then_releases(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.01)
    monitor = FakeLoadMonitor(cpu=10.0, ram=92.0)
    manager = AiQueueManager(
        score_batch=runner,
        load_monitor=monitor,
        cpu_load_max=85.0,
        ram_load_max=85.0,
        poll_interval_seconds=0.03,
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r = submit(client, ["тест оперативной памяти"] * 3)
        jid, token = r.json()["id"], r.json()["token"]
        time.sleep(0.35)
        st = client.get(f"/api/ai/jobs/{jid}", headers={"X-Job-Token": token}).json()
        assert st["state"] == "queued"
        assert st["reason"] == "ram_load"
        assert st["ramLoad"] == 92.0
        assert runner.batches == []

        monitor.ram = 40.0
        _, _, events = read_stream_bounded(client, jid, token)
        assert events[-1] == {"type": "done", "sampleSize": 3}
    finally:
        manager.shutdown()


def test_second_job_reports_busy_and_never_interleaves_with_running(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.04)
    monitor = FakeLoadMonitor(cpu=5, ram=5)
    manager = AiQueueManager(score_batch=runner, load_monitor=monitor, micro_batch_size=5)
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r1 = submit(client, [f"A{i}" for i in range(20)], ip="10.1.0.1").json()
        r2 = submit(client, [f"B{i}" for i in range(20)], ip="10.1.0.2").json()
        # Give job 1 a chance to start running.
        assert wait_until(
            lambda: client.get(
                f"/api/ai/jobs/{r1['id']}", headers={"X-Job-Token": r1["token"]}
            ).json()["state"]
            == "running"
        )
        st2 = client.get(
            f"/api/ai/jobs/{r2['id']}", headers={"X-Job-Token": r2["token"]}
        ).json()
        assert st2["state"] == "queued"
        assert st2["reason"] == "busy"
        assert st2["position"] >= 1

        read_stream_bounded(client, r2["id"], r2["token"])
        seq = runner.all_texts()
        a_idx = [i for i, t in enumerate(seq) if t.startswith("A")]
        b_idx = [i for i, t in enumerate(seq) if t.startswith("B")]
        assert max(a_idx) < min(b_idx)
        assert runner.max_concurrent == 1
    finally:
        manager.shutdown()


def test_cancel_queued_and_cancel_running(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.03)
    monitor = FakeLoadMonitor(cpu=99, ram=10)  # Keep everything queued initially.
    manager = AiQueueManager(
        score_batch=runner, load_monitor=monitor, micro_batch_size=4, poll_interval_seconds=0.03
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r_q = submit(client, ["отмена в очереди"] * 10, ip="10.2.0.1").json()
        r_del = client.delete(
            f"/api/ai/jobs/{r_q['id']}", headers={"X-Job-Token": r_q["token"]}
        )
        assert r_del.status_code == 204
        # Idempotent cancel.
        assert client.delete(
            f"/api/ai/jobs/{r_q['id']}", headers={"X-Job-Token": r_q["token"]}
        ).status_code == 204
        _, _, ev_q = read_stream_bounded(client, r_q["id"], r_q["token"])
        assert ev_q[-1]["type"] == "error" and ev_q[-1]["error"] == "cancelled"
        assert runner.batches == []

        # Running job cancellation between micro-batches.
        monitor.cpu = 5.0
        r_run = submit(client, ["длинная обработка"] * 80, ip="10.2.0.2").json()
        def started() -> bool:
            st = client.get(
                f"/api/ai/jobs/{r_run['id']}", headers={"X-Job-Token": r_run["token"]}
            ).json()
            return st["state"] == "running" and st["progress"] > 0

        assert wait_until(started)
        assert client.delete(
            f"/api/ai/jobs/{r_run['id']}", headers={"X-Job-Token": r_run["token"]}
        ).status_code == 204
        _, _, ev_run = read_stream_bounded(client, r_run["id"], r_run["token"])
        assert ev_run[-1]["type"] == "error" and ev_run[-1]["error"] == "cancelled"
        total_scored = len(runner.all_texts())
        assert total_scored < 80

        # Inputs are wiped from RAM after cancellation.
        with manager._cond:
            job_mem = manager._jobs[r_run["id"]]
            assert job_mem.items == []
            assert all(i.text == "" for i in job_mem.items)
    finally:
        manager.shutdown()


def test_per_ip_single_active_job_and_slot_release_after_done(tmp_path, monkeypatch):
    runner = FakeRunner(delay=0.03)
    manager = AiQueueManager(score_batch=runner, load_monitor=FakeLoadMonitor(), micro_batch_size=4)
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r1 = submit(client, [f"x{i}" for i in range(20)], ip="203.0.113.5")
        assert r1.status_code == 200
        r_dup = submit(client, ["second from same ip"], ip="203.0.113.5")
        assert r_dup.status_code == 429
        assert r_dup.json()["error"] == "ip_busy"
        assert int(r_dup.headers["retry-after"]) >= 1

        # Different IP works.
        r_other = submit(client, ["from other ip"], ip="203.0.113.6")
        assert r_other.status_code == 200

        # Once terminal, same IP slot is released immediately (without waiting result TTL).
        jid, tok = r1.json()["id"], r1.json()["token"]
        assert wait_until(lambda: client.get(
            f"/api/ai/jobs/{jid}", headers={"X-Job-Token": tok}
        ).json()["state"] == "done")
        r_next = submit(client, ["next batch from same user"], ip="203.0.113.5")
        assert r_next.status_code == 200
        read_stream_bounded(client, r_next.json()["id"], r_next.json()["token"])
    finally:
        manager.shutdown()


def test_global_queue_full_and_rate_limit_429(tmp_path, monkeypatch):
    manager = AiQueueManager(
        score_batch=FakeRunner(), load_monitor=FakeLoadMonitor(cpu=99), max_queued=2
    )
    client, _ = make_env(tmp_path, monkeypatch, manager, create_limit=100)
    try:
        assert submit(client, ["a"], ip="10.3.0.1").status_code == 200
        assert submit(client, ["b"], ip="10.3.0.2").status_code == 200
        r3 = submit(client, ["c"], ip="10.3.0.3")
        assert r3.status_code == 429
        assert r3.json()["error"] == "queue_full"
        assert "retry-after" in r3.headers
    finally:
        manager.shutdown()

    # Rate limiter (small limit so 4th create is rejected regardless of queue state).
    rl_dir = tmp_path / "rl2"
    rl_dir.mkdir(exist_ok=True)
    manager3 = AiQueueManager(
        score_batch=FakeRunner(), load_monitor=FakeLoadMonitor(cpu=99), max_queued=50
    )
    client3, _ = make_env(rl_dir, monkeypatch, manager3, create_limit=3)
    try:
        headers = {"X-Forwarded-For": "10.9.0.1"}
        codes = [
            client3.post("/api/ai/jobs", json={"items": []}, headers=headers).status_code
            for _ in range(4)
        ]
        assert codes[:3] == [422, 422, 422]
        assert codes[3] == 429
        r4 = client3.post("/api/ai/jobs", json={"items": []}, headers=headers)
        assert r4.json()["error"] == "rate_limited"
        assert "retry-after" in r4.headers
        # Another IP is unaffected (limiter is per-IP).
        assert submit(client3, ["ok"], ip="10.9.0.2").status_code == 200
    finally:
        manager3.shutdown()


def test_token_auth_and_invalid_id_semantics(tmp_path, monkeypatch):
    manager = AiQueueManager(
        score_batch=FakeRunner(), load_monitor=FakeLoadMonitor(cpu=99)
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r = submit(client, ["секретный текст"]).json()
        jid, tok = r["id"], r["token"]

        # No token / wrong token / nonexistent id must be indistinguishable 404.
        no_tok = client.get(f"/api/ai/jobs/{jid}")
        bad_tok = client.get(f"/api/ai/jobs/{jid}", headers={"X-Job-Token": "x" * 43})
        other_id = "f" * 32
        if other_id == jid:
            other_id = "e" * 32
        missing = client.get(
            f"/api/ai/jobs/{other_id}", headers={"X-Job-Token": tok}
        )
        assert no_tok.status_code == bad_tok.status_code == missing.status_code == 404
        assert no_tok.json() == bad_tok.json() == missing.json() == {"error": "not_found"}

        # Wrong token cannot cancel or stream.
        assert client.delete(f"/api/ai/jobs/{jid}", headers={"X-Job-Token": "bad"}).status_code == 404
        with client.stream("GET", f"/api/ai/jobs/{jid}/events") as resp:
            assert resp.status_code == 404

        # Malformed id -> 422.
        assert client.get(
            "/api/ai/jobs/not-a-hex-id", headers={"X-Job-Token": tok}
        ).status_code == 422

        # Correct token works, and token never leaks into status or NDJSON body.
        st = client.get(f"/api/ai/jobs/{jid}", headers={"X-Job-Token": tok})
        assert st.status_code == 200
        assert tok not in st.text
    finally:
        manager.shutdown()


def test_feature_flag_off_blocks_every_ai_route(tmp_path, monkeypatch):
    runner = FakeRunner()
    manager = AiQueueManager(score_batch=runner, load_monitor=FakeLoadMonitor())
    client, _ = make_env(tmp_path, monkeypatch, manager, server_nlp=False)
    try:
        r = submit(client, ["текст"])
        assert r.status_code == 503 and r.json() == {"error": "nlp_disabled"}
        fake_id = "a" * 32
        h = {"X-Job-Token": "b" * 43}
        assert client.get(f"/api/ai/jobs/{fake_id}", headers=h).status_code == 503
        assert client.get(f"/api/ai/jobs/{fake_id}/events", headers=h).status_code == 503
        assert client.delete(f"/api/ai/jobs/{fake_id}", headers=h).status_code == 503
        assert runner.batches == []
    finally:
        manager.shutdown()


@pytest.mark.parametrize(
    "body",
    [
        {"items": []},
        {"items": [{"i": i, "text": "x"} for i in range(5001)]},
        {"items": [{"i": 1, "text": "x"}, {"i": 1, "text": "y"}]},
        {"items": [{"i": 0, "text": ""}]},
        {"items": [{"i": 0, "text": "я" * 4097}]},
        {"items": [{"i": -1, "text": "x"}]},
        {"items": [{"i": 0, "text": "x", "author": "не base64url"}]},
        {"items": [{"i": 0, "text": "x", "author": "a" * 257}]},
        {"items": [{"i": 0, "text": "x", "name": "Реальное Имя"}]},
        {"items": [{"i": 0, "text": "x", "authorId": "p1"}]},
        {"items": [{"i": 0, "text": "x"}], "extra": 1},
    ],
)
def test_validation_rejects_bad_payloads(tmp_path, monkeypatch, body):
    runner = FakeRunner()
    manager = AiQueueManager(score_batch=runner, load_monitor=FakeLoadMonitor())
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        r = client.post("/api/ai/jobs", json=body)
        assert r.status_code == 422, r.text
        assert r.json()["error"] in ("invalid_request", "payload_too_large")
    finally:
        manager.shutdown()


def test_payload_too_large_413(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_JOB_MAX_BODY_BYTES", str(64 * 1024))
    manager = AiQueueManager(score_batch=FakeRunner(), load_monitor=FakeLoadMonitor())
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        big = json.dumps(
            {"items": [{"i": i, "text": "я" * 1000} for i in range(300)]},
            ensure_ascii=False,
        ).encode("utf-8")
        assert len(big) > 64 * 1024
        r = client.post(
            "/api/ai/jobs",
            content=big,
            headers={"Content-Type": "application/json"},
        )
        assert r.status_code == 413
        assert r.json()["error"] == "payload_too_large"
    finally:
        manager.shutdown()


def test_queue_ttl_and_result_retention_ttl(tmp_path, monkeypatch):
    clock = FakeClock(1000.0)
    runner = FakeRunner(delay=0.0)
    monitor = FakeLoadMonitor(cpu=99.0, ram=10.0)
    manager = AiQueueManager(
        score_batch=runner,
        load_monitor=monitor,
        queue_ttl_seconds=100.0,
        result_ttl_seconds=40.0,
        clock=clock,
        poll_interval_seconds=0.02,
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        # Job expires while waiting in queue.
        r_exp = submit(client, ["просроченная задача"]).json()
        clock.advance(150.0)
        assert wait_until(
            lambda: manager.get_status(r_exp["id"])["state"] == "cancelled"
        )
        st = manager.get_status(r_exp["id"])
        assert st["error"] == "queue_timeout"
        assert runner.batches == []

        # Result TTL drops finished job from RAM.
        monitor.cpu = 5.0
        r_ok = submit(client, ["нормальная задача"]).json()
        read_stream_bounded(client, r_ok["id"], r_ok["token"])
        assert manager.get_status(r_ok["id"])["state"] == "done"
        clock.advance(60.0)
        assert manager.get_status(r_ok["id"]) is None
        assert client.get(
            f"/api/ai/jobs/{r_ok['id']}", headers={"X-Job-Token": r_ok["token"]}
        ).status_code == 404
    finally:
        manager.shutdown()


def test_reconnect_after_index_replays_only_unseen_results(tmp_path, monkeypatch):
    manager = AiQueueManager(
        score_batch=FakeRunner(delay=0.0), load_monitor=FakeLoadMonitor(), micro_batch_size=4
    )
    client, _ = make_env(tmp_path, monkeypatch, manager)
    try:
        texts = [f"фраза {i}" for i in range(10)]
        r = submit(client, texts).json()
        read_stream_bounded(client, r["id"], r["token"])
        _, raw, events = read_stream_bounded(client, r["id"], r["token"], after=7)
        assert "фраза" not in raw  # no raw input text ever appears in stream
        results = [e for e in events if e["type"] == "result"]
        assert [e["i"] for e in results] == [7, 8, 9]
        assert events[-1]["type"] == "done"
    finally:
        manager.shutdown()


def test_inference_error_marks_job_error_and_wipes_texts(tmp_path, monkeypatch, caplog):
    canary = "CANARY_SUPER_SECRET_TEXT_XYZ_4242"

    def boom(texts: list[str]):
        raise RuntimeError(f"onnx failed on: {texts[0]}")

    manager = AiQueueManager(score_batch=boom, load_monitor=FakeLoadMonitor(), micro_batch_size=2)
    client, root = make_env(tmp_path, monkeypatch, manager)
    try:
        with caplog.at_level(logging.DEBUG):
            r = submit(client, [canary, canary]).json()
            _, raw, events = read_stream_bounded(client, r["id"], r["token"])
        assert canary not in raw
        assert canary not in caplog.text
        assert r["token"] not in raw and r["token"] not in caplog.text
        assert events[-1] == {"type": "error", "error": "inference_error"}
        assert manager.get_status(r["id"])["state"] == "error"
        with manager._cond:
            assert manager._jobs[r["id"]].items == []

        # Nothing on disk contains the canary.
        for path in root.rglob("*"):
            if path.is_file():
                assert canary.encode("utf-8") not in path.read_bytes()
    finally:
        manager.shutdown()


def test_canary_absent_from_logs_and_disk_on_happy_path(tmp_path, monkeypatch, caplog):
    canary = "CANARY_HAPPY_PATH_SECRET_13579"
    manager = AiQueueManager(
        score_batch=FakeRunner(delay=0.0), load_monitor=FakeLoadMonitor(), micro_batch_size=8
    )
    client, root = make_env(tmp_path, monkeypatch, manager)
    try:
        with caplog.at_level(logging.DEBUG):
            r = submit(client, [canary] * 20).json()
            _, raw, events = read_stream_bounded(client, r["id"], r["token"])
        assert len([e for e in events if e["type"] == "result"]) == 20
        assert canary not in raw and r["token"] not in raw
        assert canary not in caplog.text and r["token"] not in caplog.text
        for path in root.rglob("*"):
            if path.is_file():
                data = path.read_bytes()
                assert canary.encode("utf-8") not in data
                assert r["token"].encode("utf-8") not in data
        assert logging.getLogger("uvicorn.access").disabled is True
    finally:
        manager.shutdown()
