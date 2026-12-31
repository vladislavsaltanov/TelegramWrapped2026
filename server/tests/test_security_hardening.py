"""Security hardening regression tests (CSRF, JSON content-type, fail-closed load,
and FastAPI <-> JSON Schema conformance for the AI queue endpoints)."""

from __future__ import annotations

import json
import re
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai_queue import AiQueueManager
from app.limits import SearchRateLimiter
from app.links import LinkStore
from app.main import AiJobItemModel, create_app
from app.system_load import LoadSnapshot, SystemLoadMonitor, _clamp_pct

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMAS_DIR = REPO_ROOT / "contracts" / "schemas"


class LowLoadMonitor:
    def sample(self) -> LoadSnapshot:
        return LoadSnapshot(10.0, 20.0)


class FakeRunner:
    def __init__(self) -> None:
        self.batches: list[list[str]] = []

    def __call__(self, texts: list[str]) -> list[dict[str, float]]:
        self.batches.append(list(texts))
        return [{"emo:joy": 0.9} for _ in texts]


def make_client(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    manager: AiQueueManager | None = None,
    *,
    ai_create_limit: int = 1000,
    link_limit: int = 1000,
    links: bool = False,
) -> tuple[TestClient, AiQueueManager]:
    flags_path = tmp_path / "flags.json"
    flags_path.write_text(
        json.dumps({"soundtrack": False, "serverNlp": True, "links": links}),
        encoding="utf-8",
    )
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    monkeypatch.setenv("LINKS_DB_PATH", str(tmp_path / "links.db"))
    manager = manager or AiQueueManager(
        score_batch=FakeRunner(), load_monitor=LowLoadMonitor()
    )
    store = LinkStore(tmp_path / "links.db")
    app = create_app(
        ai_queue=manager,
        ai_create_limiter=SearchRateLimiter(
            limit=ai_create_limit, window_seconds=60.0
        ),
        link_store=store,
        link_limiter=SearchRateLimiter(limit=link_limit, window_seconds=3600.0),
    )
    client = TestClient(
        app, raise_server_exceptions=False, client=("127.0.0.1", 50000)
    )
    return client, manager


def wait_done(client: TestClient, job_id: str, token: str) -> dict[str, Any]:
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        r = client.get(
            f"/api/ai/jobs/{job_id}", headers={"X-Job-Token": token}
        )
        assert r.status_code == 200
        body = r.json()
        if body["state"] in ("done", "error", "cancelled"):
            return body
        time.sleep(0.02)
    raise AssertionError("job did not finish in time")


def test_csrf_cross_site_blocked_without_consuming_limits(
    tmp_path, monkeypatch
):
    client, manager = make_client(
        tmp_path,
        monkeypatch,
        ai_create_limit=1,
        link_limit=1,
        links=True,
    )
    try:
        evil_payload = json.dumps(
            {"items": [{"i": i, "text": "spam"} for i in range(50)]}
        )
        for headers in (
            {
                "Content-Type": "text/plain",
                "Origin": "https://evil.example",
                "Sec-Fetch-Site": "cross-site",
            },
            {
                "Content-Type": "application/json",
                "Sec-Fetch-Site": "cross-site",
            },
            {"Origin": "https://evil.example"},
            {"Origin": "null"},
        ):
            r = client.post(
                "/api/ai/jobs",
                content=evil_payload,
                headers=headers,
            )
            assert r.status_code == 403, r.text
            assert r.json()["error"] == "forbidden_origin"
            assert r.headers["cache-control"] == "no-store"
            assert manager.stats()["jobs_in_memory"] == 0

        # Cross-site link creation is also blocked before burning link quota.
        r_link_csrf = client.post(
            "/api/w",
            content=b"ciphertext",
            headers={
                "Content-Type": "text/plain",
                "Origin": "https://evil.example",
                "Sec-Fetch-Site": "cross-site",
            },
        )
        assert r_link_csrf.status_code == 403

        # Same-origin POSTs still succeed (limiter budget untouched by CSRF).
        ok_ai = client.post(
            "/api/ai/jobs",
            json={"items": [{"i": 0, "text": "спасибо"}]},
            headers={
                "Origin": "http://testserver",
                "Sec-Fetch-Site": "same-origin",
            },
        )
        assert ok_ai.status_code == 200, ok_ai.text

        ok_link = client.post(
            "/api/w",
            content=b"ciphertext",
            headers={"Origin": "http://testserver"},
        )
        assert ok_link.status_code == 200, ok_link.text

        # Host header matching custom Origin (production domain) works.
        r_prod_origin = client.post(
            "/api/ai/jobs",
            json={"items": [{"i": 0, "text": "привет"}]},
            headers={
                "Host": "wrapped.madebykowie.ru",
                "Origin": "https://wrapped.madebykowie.ru",
                "Sec-Fetch-Site": "same-origin",
            },
        )
        assert r_prod_origin.status_code in (200, 429)
        assert r_prod_origin.status_code != 403

        # Trusted proxy rewriting Host but setting X-Forwarded-Host is accepted;
        # spoofed X-Forwarded-Host from an UNTRUSTED client is ignored.
        peer_override = TestClient(
            client.app,
            raise_server_exceptions=False,
            client=("8.8.8.8", 50000),
        )
        spoof = peer_override.post(
            "/api/ai/jobs",
            json={"items": [{"i": 0, "text": "spoof test"}]},
            headers={
                "Host": "internal-upstream:8000",
                "X-Forwarded-Host": "evil.example",
                "Origin": "https://evil.example",
            },
        )
        assert spoof.status_code == 403

        # Cross-site DELETE on an existing job is rejected and does not cancel.
        job_id = ok_ai.json()["id"]
        token = ok_ai.json()["token"]
        r_del = client.delete(
            f"/api/ai/jobs/{job_id}",
            headers={
                "X-Job-Token": token,
                "Sec-Fetch-Site": "cross-site",
                "Origin": "https://evil.example",
            },
        )
        assert r_del.status_code == 403
        st = client.get(
            f"/api/ai/jobs/{job_id}", headers={"X-Job-Token": token}
        ).json()
        assert st["state"] != "cancelled"
        final = wait_done(client, job_id, token)
        assert final["state"] == "done"
    finally:
        manager.shutdown()


def test_ai_jobs_requires_json_content_type(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_JOB_MAX_BODY_BYTES", str(64 * 1024))
    client, manager = make_client(tmp_path, monkeypatch)
    try:
        body = json.dumps({"items": [{"i": 0, "text": "привет"}]})
        r = client.post(
            "/api/ai/jobs",
            content=body,
            headers={"Content-Type": "text/plain"},
        )
        assert r.status_code == 415
        assert r.json()["error"] == "unsupported_media_type"
        assert manager.stats()["jobs_in_memory"] == 0

        # 413 body cap still wins even when Content-Type is wrong.
        big = json.dumps(
            {"items": [{"i": i, "text": "я" * 1000} for i in range(300)]},
            ensure_ascii=False,
        )
        r_big = client.post(
            "/api/ai/jobs",
            content=big,
            headers={"Content-Type": "text/plain"},
        )
        assert r_big.status_code == 413

        # charset parameter is accepted.
        r_ok = client.post(
            "/api/ai/jobs",
            content=body.encode("utf-8"),
            headers={"Content-Type": "application/json; charset=utf-8"},
        )
        assert r_ok.status_code == 200, r_ok.text
        wait_done(client, r_ok.json()["id"], r_ok.json()["token"])
    finally:
        manager.shutdown()


def test_load_monitor_fails_closed_on_errors(tmp_path, monkeypatch):
    # 1. Monitor raises from the very start: initial load is 100/100, so the head
    # of the queue is NOT admitted until a real healthy sample arrives.
    class BrokenMonitor:
        def __init__(self) -> None:
            self.broken = True

        def sample(self) -> LoadSnapshot:
            if self.broken:
                raise OSError("proc/stat unreadable")
            return LoadSnapshot(5.0, 10.0)

    monitor = BrokenMonitor()
    runner = FakeRunner()
    manager = AiQueueManager(score_batch=runner, load_monitor=monitor)
    try:
        job_id, token, _, state = manager.submit(
            [AiJobItemModel(i=0, text="тест нагрузки")], "10.0.0.5"
        )
        assert state == "queued"
        time.sleep(0.15)
        st = manager.get_status(job_id)
        assert st is not None
        assert st["state"] == "queued"
        assert st["reason"] in ("cpu_load", "ram_load")
        assert st["cpuLoad"] >= 85.0
        assert st["ramLoad"] >= 85.0
        assert runner.batches == []

        # Once a healthy reading is available, admission recovers.
        monitor.broken = False
        manager._refresh_load(force=True)
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            st = manager.get_status(job_id)
            if st and st["state"] == "done":
                break
            time.sleep(0.02)
        st = manager.get_status(job_id)
        assert st is not None and st["state"] == "done"
    finally:
        manager.shutdown()

    # 2. Transient monitor error after a healthy reading keeps the last known
    # load rather than replacing it with a fake 0% (fail-open) or crashing.
    manager2 = AiQueueManager(
        score_batch=FakeRunner(), load_monitor=LowLoadMonitor()
    )
    try:
        manager2._refresh_load(force=True)
        assert manager2._load.cpu_percent == 10.0

        def boom():
            raise RuntimeError("sensor failure")

        manager2._load_monitor.sample = boom  # type: ignore[method-assign]
        manager2._refresh_load(force=True)
        assert manager2._load.cpu_percent == 10.0
        assert manager2._load.ram_percent == 20.0
    finally:
        manager2.shutdown()

    # 3. Low-level reader errors and NaN readings never silently become 0%.
    assert _clamp_pct(float("nan")) == 100.0
    sys_mon = SystemLoadMonitor(
        proc_root=tmp_path / "missing_proc",
        cgroup_root=tmp_path / "missing_cgroup",
    )
    with pytest.raises(RuntimeError):
        sys_mon._read_linux_cpu_percent()
    with pytest.raises(RuntimeError):
        sys_mon._read_linux_ram_percent()


def _validate_json_schema(
    value: Any, schema: dict[str, Any], path: str = "$"
) -> list[str]:
    errors: list[str] = []
    t = schema.get("type")
    if t is not None:
        types = t if isinstance(t, list) else [t]
        ok = False
        for item in types:
            if item == "object" and isinstance(value, dict):
                ok = True
            elif item == "array" and isinstance(value, list):
                ok = True
            elif item == "string" and isinstance(value, str):
                ok = True
            elif item == "integer" and isinstance(value, int) and not isinstance(value, bool):
                ok = True
            elif item == "number" and isinstance(value, (int, float)) and not isinstance(value, bool):
                ok = True
            elif item == "boolean" and isinstance(value, bool):
                ok = True
            elif item == "null" and value is None:
                ok = True
        if not ok:
            errors.append(f"{path}: expected type {types}, got {type(value).__name__}")
            return errors
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: value not in enum")
    if isinstance(value, str):
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: pattern mismatch")
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: too short")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: too long")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: below minimum")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: above maximum")
    if isinstance(value, dict):
        for req in schema.get("required", []):
            if req not in value:
                errors.append(f"{path}: missing required {req}")
        props = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in props:
                    errors.append(f"{path}: unexpected key {key}")
        for key, sub in props.items():
            if key in value:
                errors.extend(
                    _validate_json_schema(value[key], sub, f"{path}.{key}")
                )
    if isinstance(value, list) and "items" in schema:
        for idx, item in enumerate(value):
            errors.extend(
                _validate_json_schema(item, schema["items"], f"{path}[{idx}]")
            )
    return errors


def test_live_http_ai_payloads_match_contract_schemas(tmp_path, monkeypatch):
    client, manager = make_client(tmp_path, monkeypatch)
    create_schema = json.loads(
        (SCHEMAS_DIR / "api-ai-job-create.schema.json").read_text("utf-8")
    )
    create_resp_schema = json.loads(
        (SCHEMAS_DIR / "api-ai-job-create-response.schema.json").read_text("utf-8")
    )
    status_schema = json.loads(
        (SCHEMAS_DIR / "api-ai-job-status.schema.json").read_text("utf-8")
    )
    try:
        request_body = {
            "items": [
                {"i": 0, "text": "спасибо большое", "author": "abc_DEF-123"},
                {"i": 7, "text": "когда созвон?", "author": "xyz_987-abc"},
            ]
        }
        assert (
            _validate_json_schema(request_body, create_schema) == []
        )
        r = client.post("/api/ai/jobs", json=request_body)
        assert r.status_code == 200
        created = r.json()
        assert _validate_json_schema(created, create_resp_schema) == []

        statuses = [client.get(f"/api/ai/jobs/{created['id']}", headers={"X-Job-Token": created["token"]}).json()]
        final = wait_done(client, created["id"], created["token"])
        statuses.append(final)
        for st in statuses:
            assert _validate_json_schema(st, status_schema) == []

        # Validate each NDJSON status event (minus `type` discriminator) too.
        with client.stream(
            "GET",
            f"/api/ai/jobs/{created['id']}/events",
            headers={"X-Job-Token": created["token"]},
        ) as stream:
            raw = stream.read().decode("utf-8")
        for line in raw.splitlines():
            if not line.strip():
                continue
            ev = json.loads(line)
            if ev.get("type") == "status":
                pure = {k: v for k, v in ev.items() if k != "type"}
                assert _validate_json_schema(pure, status_schema) == []
    finally:
        manager.shutdown()
