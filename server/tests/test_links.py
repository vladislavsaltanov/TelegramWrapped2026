from __future__ import annotations

import asyncio
import json
import logging
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import (
    LINK_CREATES_PER_HOUR,
    LINK_MAX_BYTES,
    LINK_TTL_DAYS,
    create_app,
)

START = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc).timestamp()
MAX_BYTES = 204800


class FakeClock:
    def __init__(self, now: float = START) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


def write_flags(path: Path, *, links: bool) -> None:
    path.write_text(
        json.dumps({"soundtrack": True, "serverNlp": False, "links": links}),
        encoding="utf-8",
    )


def build_application(
    monkeypatch,
    tmp_path,
    *,
    links: bool = True,
    clock: FakeClock | None = None,
    env: dict[str, int | str] | None = None,
):
    flags_path = tmp_path / "flags.json"
    write_flags(flags_path, links=links)
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    db_path = tmp_path / "links.sqlite3"
    if "LINKS_DB_PATH" not in (env or {}):
        monkeypatch.setenv("LINKS_DB_PATH", str(db_path))
    for name, value in (env or {}).items():
        monkeypatch.setenv(name, str(value))
    fake_clock = clock or FakeClock()
    return create_app(now=fake_clock), flags_path, fake_clock


def build_client(
    monkeypatch,
    tmp_path,
    *,
    links: bool = True,
    clock: FakeClock | None = None,
    env: dict[str, int | str] | None = None,
    peer: str = "testclient",
):
    application, flags_path, fake_clock = build_application(
        monkeypatch, tmp_path, links=links, clock=clock, env=env
    )
    return (
        TestClient(application, client=(peer, 50000)),
        flags_path,
        fake_clock,
    )


def call_asgi(
    application,
    *,
    method: str,
    path: str,
    body_chunks: list[bytes],
    headers: list[tuple[bytes, bytes]] | None = None,
    peer: str = "testclient",
):
    receive_calls = 0
    messages = [
        {
            "type": "http.request",
            "body": chunk,
            "more_body": index < len(body_chunks) - 1,
        }
        for index, chunk in enumerate(body_chunks)
    ]
    if not messages:
        messages = [{"type": "http.request", "body": b"", "more_body": False}]

    async def receive():
        nonlocal receive_calls
        if receive_calls < len(messages):
            message = messages[receive_calls]
            receive_calls += 1
            return message
        receive_calls += 1
        return {"type": "http.disconnect"}

    sent: list[dict] = []

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "root_path": "",
        "headers": headers or [],
        "client": (peer, 50000),
        "server": ("testserver", 80),
    }
    asyncio.run(application(scope, receive, send))
    status = next(m["status"] for m in sent if m["type"] == "http.response.start")
    body = b"".join(
        m.get("body", b"") for m in sent if m["type"] == "http.response.body"
    )
    return status, body, receive_calls


def test_link_create_get_delete_roundtrip_raw_binary(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    ciphertext = bytes(range(256)) + b"\x00\xff\x00" + b"cipher-canary-4d8e2f"

    created = client.post(
        "/api/w",
        content=ciphertext,
        headers={"Content-Type": "application/octet-stream"},
    )
    assert created.status_code == 200
    data = created.json()
    assert set(data) == {"id", "deleteToken", "expiresAt"}
    assert re.fullmatch(r"[0-9a-f]{32}", data["id"])
    assert re.fullmatch(r"[A-Za-z0-9_-]{32,128}", data["deleteToken"])
    assert data["expiresAt"] == "2026-12-30T12:00:00Z"
    assert created.headers["Cache-Control"] == "no-store"

    fetched = client.get(f"/api/w/{data['id']}")
    assert fetched.status_code == 200
    assert fetched.headers["Content-Type"] == "application/octet-stream"
    assert fetched.headers["Cache-Control"] == "no-store"
    assert fetched.content == ciphertext

    deleted = client.delete(
        f"/api/w/{data['id']}",
        headers={"X-Delete-Token": data["deleteToken"]},
    )
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert deleted.headers["Cache-Control"] == "no-store"
    assert client.get(f"/api/w/{data['id']}").status_code == 404


def test_link_accepts_any_content_type_as_raw_bytes(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    payload = b"\x00\x01\x02not-json"
    created = client.post(
        "/api/w", content=payload, headers={"Content-Type": "application/json"}
    )
    assert created.status_code == 200
    fetched = client.get(f"/api/w/{created.json()['id']}")
    assert fetched.content == payload


def test_link_empty_body_rejected(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    response = client.post("/api/w", content=b"")
    assert response.status_code == 422
    assert response.json() == {"error": "empty_body"}


def test_link_payload_limit_accepts_max_and_rejects_over(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    accepted = client.post("/api/w", content=b"\xab" * MAX_BYTES)
    assert accepted.status_code == 200
    fetched = client.get(f"/api/w/{accepted.json()['id']}")
    assert len(fetched.content) == MAX_BYTES

    rejected = client.post("/api/w", content=b"\xab" * (MAX_BYTES + 1))
    assert rejected.status_code == 413
    assert rejected.json() == {"error": "payload_too_large"}


def test_link_over_limit_content_length_rejected_before_reading(monkeypatch, tmp_path):
    application, _, _ = build_application(monkeypatch, tmp_path)
    status, body, receive_calls = call_asgi(
        application,
        method="POST",
        path="/api/w",
        body_chunks=[b"never-read"],
        headers=[(b"content-length", str(MAX_BYTES + 1).encode())],
    )
    assert status == 413
    assert json.loads(body) == {"error": "payload_too_large"}
    assert receive_calls == 0


def test_link_over_limit_chunked_stops_reading_after_limit(monkeypatch, tmp_path):
    application, _, _ = build_application(monkeypatch, tmp_path)
    status, body, receive_calls = call_asgi(
        application,
        method="POST",
        path="/api/w",
        body_chunks=[
            b"a" * MAX_BYTES,
            b"b",
            b"c" * MAX_BYTES,
            b"d" * MAX_BYTES,
        ],
        headers=[(b"transfer-encoding", b"chunked")],
    )
    assert status == 413
    assert json.loads(body) == {"error": "payload_too_large"}
    assert receive_calls == 2


def test_link_chunked_exact_limit_accepted(monkeypatch, tmp_path):
    application, _, _ = build_application(monkeypatch, tmp_path)
    status, body, _ = call_asgi(
        application,
        method="POST",
        path="/api/w",
        body_chunks=[b"x" * 100_000, b"y" * (MAX_BYTES - 100_000)],
        headers=[(b"transfer-encoding", b"chunked")],
    )
    assert status == 200
    data = json.loads(body)
    assert set(data) == {"id", "deleteToken", "expiresAt"}


def test_ids_and_tokens_are_random_unique_and_only_hash_stored(
    monkeypatch, tmp_path
):
    client, _, _ = build_client(monkeypatch, tmp_path)
    ids: set[str] = set()
    tokens: set[str] = set()
    for index in range(5):
        response = client.post("/api/w", content=f"ciphertext-{index}".encode())
        assert response.status_code == 200
        data = response.json()
        ids.add(data["id"])
        tokens.add(data["deleteToken"])

    assert len(ids) == 5
    assert len(tokens) == 5
    assert all(re.fullmatch(r"[0-9a-f]{32}", value) for value in ids)
    assert all(re.fullmatch(r"[A-Za-z0-9_-]{32,128}", value) for value in tokens)
    assert all(len(bytes.fromhex(value)) == 16 for value in ids)

    with closing(sqlite3.connect(tmp_path / "links.sqlite3")) as connection:
        columns = [
            row[1] for row in connection.execute("PRAGMA table_info(links)")
        ]
        entries = connection.execute(
            "SELECT ciphertext, token_hash, expires_at FROM links"
        ).fetchall()
    assert columns == ["id", "ciphertext", "token_hash", "expires_at"]
    assert len(entries) == 5
    for ciphertext, token_hash, expires_at in entries:
        assert isinstance(ciphertext, bytes)
        assert token_hash not in tokens
        assert len(token_hash) == 64
        assert isinstance(expires_at, int)


def test_sqlite_pragmas_schema_and_no_raw_token_on_disk(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    created = client.post("/api/w", content=b"secret-ciphertext").json()

    store = client.app.state.link_store
    assert store._path == tmp_path / "links.sqlite3"
    with store._connect() as connection:
        assert connection.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
        assert connection.execute("PRAGMA secure_delete").fetchone()[0] == 1
        assert connection.execute("PRAGMA synchronous").fetchone()[0] == 1
        assert connection.execute("PRAGMA busy_timeout").fetchone()[0] == 5000
        index_rows = connection.execute("PRAGMA index_list(links)").fetchall()
        indexes = {
            row[1]: [
                info[2]
                for info in connection.execute(
                    f"PRAGMA index_info('{row[1]}')"
                ).fetchall()
            ]
            for row in index_rows
        }
    assert indexes.get("links_expires_at") == ["expires_at"]

    token_bytes = created["deleteToken"].encode("utf-8")
    for suffix in ("", "-wal", "-shm"):
        path = tmp_path / f"links.sqlite3{suffix}"
        if path.exists():
            assert token_bytes not in path.read_bytes()


def test_link_persists_delete_persists_across_app_instances(monkeypatch, tmp_path):
    clock = FakeClock()
    first_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    created = first_client.post("/api/w", content=b"persisted-ciphertext").json()
    first_client.close()

    second_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    fetched = second_client.get(f"/api/w/{created['id']}")
    assert fetched.status_code == 200
    assert fetched.content == b"persisted-ciphertext"

    deleted = second_client.delete(
        f"/api/w/{created['id']}",
        headers={"X-Delete-Token": created["deleteToken"]},
    )
    assert deleted.status_code == 204
    second_client.close()

    third_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    assert third_client.get(f"/api/w/{created['id']}").status_code == 404


def test_ttl_expiry_persists_and_row_is_purged(monkeypatch, tmp_path):
    clock = FakeClock()
    first_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    created = first_client.post("/api/w", content=b"expiring").json()
    first_client.close()

    clock.now += LINK_TTL_DAYS * 24 * 60 * 60 - 1
    second_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    assert second_client.get(f"/api/w/{created['id']}").content == b"expiring"
    second_client.close()

    clock.now += 1
    third_client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    expired = third_client.get(f"/api/w/{created['id']}")
    assert expired.status_code == 404
    assert expired.json() == {"error": "not_found"}
    third_client.close()

    with closing(sqlite3.connect(tmp_path / "links.sqlite3")) as connection:
        assert connection.execute("SELECT COUNT(*) FROM links").fetchone()[0] == 0


def test_ttl_expiry_missing_and_expired_are_indistinguishable(monkeypatch, tmp_path):
    clock = FakeClock()
    client, _, _ = build_client(monkeypatch, tmp_path, clock=clock)
    created = client.post("/api/w", content=b"secret")
    data = created.json()
    assert data["expiresAt"] == "2026-12-30T12:00:00Z"

    clock.now += LINK_TTL_DAYS * 24 * 60 * 60 - 1
    assert client.get(f"/api/w/{data['id']}").status_code == 200

    clock.now += 1
    expired = client.get(f"/api/w/{data['id']}")
    missing = client.get(f"/api/w/{'f' * 32}")
    assert expired.status_code == missing.status_code == 404
    assert expired.json() == missing.json() == {"error": "not_found"}
    assert expired.content == missing.content
    assert expired.headers["Cache-Control"] == "no-store"

    delete_expired = client.delete(
        f"/api/w/{data['id']}",
        headers={"X-Delete-Token": data["deleteToken"]},
    )
    assert delete_expired.status_code == 404
    assert delete_expired.json() == {"error": "not_found"}


def test_delete_requires_token_and_does_not_reveal_existence(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    created = client.post("/api/w", content=b"keep-me").json()
    link_id = created["id"]
    token = created["deleteToken"]

    missing = client.delete(f"/api/w/{link_id}")
    assert missing.status_code == 404
    assert missing.json() == {"error": "not_found"}

    wrong = client.delete(
        f"/api/w/{link_id}", headers={"X-Delete-Token": "wrong-token"}
    )
    assert wrong.status_code == 404
    assert wrong.json() == {"error": "not_found"}

    unknown = client.delete(
        f"/api/w/{'a' * 32}", headers={"X-Delete-Token": token}
    )
    assert unknown.status_code == 404
    assert unknown.json() == {"error": "not_found"}
    assert client.get(f"/api/w/{link_id}").status_code == 200

    deleted = client.delete(
        f"/api/w/{link_id}", headers={"X-Delete-Token": token}
    )
    assert deleted.status_code == 204
    assert client.get(f"/api/w/{link_id}").status_code == 404
    assert (
        client.delete(
            f"/api/w/{link_id}", headers={"X-Delete-Token": token}
        ).status_code
        == 404
    )


def test_link_id_shape_validation(monkeypatch, tmp_path):
    client, _, _ = build_client(monkeypatch, tmp_path)
    for bad in ("0" * 31, "0" * 33, "A" * 32, "g" * 32, "-" * 32):
        fetched = client.get(f"/api/w/{bad}")
        assert fetched.status_code == 422
        assert fetched.json() == {"error": "invalid_id"}
        deleted = client.delete(
            f"/api/w/{bad}", headers={"X-Delete-Token": "token"}
        )
        assert deleted.status_code == 422
        assert deleted.json() == {"error": "invalid_id"}


def test_create_rate_limit_10_per_hour_per_ip_with_trusted_proxy_xff(
    monkeypatch, tmp_path
):
    clock = FakeClock()
    client, _, _ = build_client(
        monkeypatch, tmp_path, clock=clock, peer="127.0.0.1"
    )
    first_ip = {"X-Forwarded-For": "203.0.113.1"}
    for index in range(10):
        response = client.post(
            "/api/w", content=f"link-{index}".encode(), headers=first_ip
        )
        assert response.status_code == 200

    limited = client.post("/api/w", content=b"x", headers=first_ip)
    assert limited.status_code == 429
    assert limited.json() == {"error": "rate_limited"}
    assert limited.headers["Retry-After"] == "3600"

    other_ip = client.post(
        "/api/w", content=b"y", headers={"X-Forwarded-For": "203.0.113.2"}
    )
    assert other_ip.status_code == 200

    clock.now += 1800
    later = client.post("/api/w", content=b"z", headers=first_ip)
    assert later.status_code == 429
    assert later.headers["Retry-After"] == "1800"

    clock.now += 1800
    allowed = client.post("/api/w", content=b"w", headers=first_ip)
    assert allowed.status_code == 200


def test_create_rate_limit_ignores_xff_from_untrusted_peer(monkeypatch, tmp_path):
    client, _, _ = build_client(
        monkeypatch, tmp_path, peer="198.51.100.10"
    )
    for index in range(10):
        response = client.post(
            "/api/w",
            content=f"link-{index}".encode(),
            headers={"X-Forwarded-For": f"203.0.113.{index}"},
        )
        assert response.status_code == 200
    limited = client.post(
        "/api/w",
        content=b"x",
        headers={"X-Forwarded-For": "203.0.113.99"},
    )
    assert limited.status_code == 429
    assert limited.json() == {"error": "rate_limited"}


def test_storage_byte_ceiling_returns_507_and_reclaims_space(
    monkeypatch, tmp_path
):
    clock = FakeClock()
    client, _, _ = build_client(
        monkeypatch,
        tmp_path,
        clock=clock,
        env={"LINK_MAX_STORAGE_BYTES": 1000, "LINK_MAX_ENTRIES": 100},
    )
    first = client.post("/api/w", content=b"a" * 400)
    assert first.status_code == 200
    second = client.post("/api/w", content=b"b" * 600)
    assert second.status_code == 200

    full = client.post("/api/w", content=b"c")
    assert full.status_code == 507
    assert full.json() == {"error": "storage_full"}

    deleted = client.delete(
        f"/api/w/{first.json()['id']}",
        headers={"X-Delete-Token": first.json()["deleteToken"]},
    )
    assert deleted.status_code == 204
    assert client.post("/api/w", content=b"d" * 400).status_code == 200

    clock.now += LINK_TTL_DAYS * 24 * 60 * 60
    assert client.post("/api/w", content=b"e" * 1000).status_code == 200


def test_storage_entry_ceiling_returns_507(monkeypatch, tmp_path):
    client, _, _ = build_client(
        monkeypatch,
        tmp_path,
        env={"LINK_MAX_STORAGE_BYTES": 100_000, "LINK_MAX_ENTRIES": 2},
    )
    assert client.post("/api/w", content=b"one").status_code == 200
    assert client.post("/api/w", content=b"two").status_code == 200
    full = client.post("/api/w", content=b"three")
    assert full.status_code == 507
    assert full.json() == {"error": "storage_full"}


def test_links_flag_disabled_returns_503_and_is_reread(
    monkeypatch, tmp_path
):
    client, flags_path, _ = build_client(monkeypatch, tmp_path, links=False)
    for response in (
        client.post("/api/w", content=b"x"),
        client.get(f"/api/w/{'a' * 32}"),
        client.delete(
            f"/api/w/{'a' * 32}", headers={"X-Delete-Token": "token"}
        ),
    ):
        assert response.status_code == 503
        assert response.json() == {"error": "links_disabled"}
    assert client.get("/api/config").json()["links"] is False

    write_flags(flags_path, links=True)
    created = client.post("/api/w", content=b"x")
    assert created.status_code == 200
    assert client.get("/api/config").json()["links"] is True

    write_flags(flags_path, links=False)
    assert client.get(f"/api/w/{created.json()['id']}").status_code == 503
    assert client.post("/api/w", content=b"y").status_code == 503
    assert (
        client.delete(
            f"/api/w/{created.json()['id']}",
            headers={"X-Delete-Token": created.json()["deleteToken"]},
        ).status_code
        == 503
    )


def test_no_ciphertext_or_token_in_logs(monkeypatch, tmp_path, caplog, capsys):
    client, _, _ = build_client(monkeypatch, tmp_path)
    canary = b"unique-ciphertext-canary-4d8e2f"
    with caplog.at_level(logging.DEBUG):
        created = client.post("/api/w", content=canary)
        data = created.json()
        assert client.get(f"/api/w/{data['id']}").content == canary
        assert (
            client.delete(
                f"/api/w/{data['id']}",
                headers={"X-Delete-Token": data["deleteToken"]},
            ).status_code
            == 204
        )
    captured = capsys.readouterr()
    combined = caplog.text + captured.out + captured.err
    assert canary.decode() not in combined
    assert data["deleteToken"] not in combined
    assert "/api/w" not in caplog.text


def test_link_limits_match_contract_thresholds():
    thresholds_path = (
        Path(__file__).resolve().parents[2]
        / "contracts"
        / "config"
        / "thresholds.json"
    )
    limits = json.loads(thresholds_path.read_text(encoding="utf-8"))["limits"]
    assert MAX_BYTES == limits["linkMaxBytes"] == LINK_MAX_BYTES
    assert limits["linkCreatesPerHourPerIp"] == LINK_CREATES_PER_HOUR == 10
    assert limits["linkTtlDays"] == LINK_TTL_DAYS == 7
