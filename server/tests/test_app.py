from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import ConfigFlags, app, load_flags

client = TestClient(app)


def test_config_defaults_to_disabled_without_flags_file(monkeypatch, tmp_path):
    monkeypatch.setenv("FLAGS_PATH", str(tmp_path / "missing.json"))
    response = client.get("/api/config")
    assert response.status_code == 200
    assert response.json() == {"soundtrack": False, "serverNlp": False, "links": False}


def test_config_rereads_flags_without_restart(monkeypatch, tmp_path):
    flags_path = tmp_path / "flags.json"
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    flags_path.write_text(
        '{"soundtrack": true, "serverNlp": false, "links": true}', encoding="utf-8"
    )
    assert client.get("/api/config").json() == {
        "soundtrack": True,
        "serverNlp": False,
        "links": True,
    }
    flags_path.write_text(
        '{"soundtrack": false, "serverNlp": true, "links": false}', encoding="utf-8"
    )
    assert client.get("/api/config").json() == {
        "soundtrack": False,
        "serverNlp": True,
        "links": False,
    }


def test_unknown_flag_is_rejected(monkeypatch, tmp_path):
    flags_path = tmp_path / "flags.json"
    monkeypatch.setenv("FLAGS_PATH", str(flags_path))
    flags_path.write_text('{"soundtrack": true, "extra": true}', encoding="utf-8")
    try:
        load_flags()
    except ValidationError:
        pass
    else:
        raise AssertionError("unknown flag must be rejected")


def test_example_flags_file_is_valid():
    example = Path(__file__).resolve().parents[2] / "flags.example.json"
    parsed = ConfigFlags.model_validate_json(example.read_text(encoding="utf-8"))
    assert parsed.soundtrack is True
