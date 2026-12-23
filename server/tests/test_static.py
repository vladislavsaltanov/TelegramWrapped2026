from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.main import create_app


def test_spa_static_mount_falls_back_to_index(monkeypatch, tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>app</html>", encoding="utf-8")
    (dist / "asset.js").write_text("console.log(1)", encoding="utf-8")
    flags_path = tmp_path / "flags.json"
    flags_path.write_text(
        json.dumps({"soundtrack": False, "serverNlp": False, "links": False}),
        encoding="utf-8",
    )
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    monkeypatch.setenv("STATIC_DIR", str(dist))
    client = TestClient(create_app())

    assert client.get("/").text == "<html>app</html>"
    assert client.get("/w/0123456789abcdef0123456789abcdef").text == (
        "<html>app</html>"
    )
    assert client.get("/asset.js").text == "console.log(1)"
    assert client.get("/missing.js").status_code == 404
    assert client.get("/api/unknown").status_code == 404
