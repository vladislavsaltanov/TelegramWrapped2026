"""Integration tests against real Thymos + MiniLM ONNX weights (skipped if weights are absent)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.ai_queue import AiQueueManager
from app.main import create_app
from app.nlp_models import System1Runner
from app.system_load import LoadSnapshot


class _FixedLowLoad:
    """Controlled load so real-model queue tests do not hang when the developer
    machine itself is above the 85% admission threshold (e.g. RAM 88%)."""

    def sample(self) -> LoadSnapshot:
        return LoadSnapshot(10.0, 20.0)

ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = ROOT / "models"
HEADS_PATH = Path(__file__).resolve().parents[1] / "model_heads.json"

requires_weights = pytest.mark.skipif(
    not (MODELS_DIR / "system1" / "model_quint8_avx2.onnx").is_file()
    or not (MODELS_DIR / "thymos" / "model_quantized.onnx").is_file(),
    reason="System 1 ONNX weights not downloaded locally",
)


@pytest.fixture(scope="module")
def runner() -> System1Runner:
    return System1Runner(models_dir=MODELS_DIR, heads_path=HEADS_PATH, threads=2)


def test_model_heads_json_shape_and_finite_values():
    heads = json.loads(HEADS_PATH.read_text(encoding="utf-8"))
    assert heads["embeddingDim"] == 384
    assert heads["tiltClasses"] == ["work", "study", "friendly", "gaming", "smalltalk"]
    assert len(heads["styleClasses"]) == 8
    assert len(heads["topicClasses"]) == 10
    assert len(heads["mannerClasses"]) == 5
    for cls in heads["mannerClasses"]:
        m_arr = np.asarray(heads["mannerPrototypes"][cls], dtype=np.float32)
        assert m_arr.ndim == 2 and m_arr.shape[1] == 384 and m_arr.shape[0] >= 20
        assert np.isfinite(m_arr).all()
        assert np.all(np.abs(np.linalg.norm(m_arr, axis=1) - 1.0) < 0.01)
    total_tilt = 0
    for cls in heads["tiltClasses"]:
        arr = np.asarray(heads["tiltPrototypes"][cls], dtype=np.float32)
        assert arr.shape[1] == 384 and arr.shape[0] >= 10
        assert np.isfinite(arr).all()
        norms = np.linalg.norm(arr, axis=1)
        assert np.all(np.abs(norms - 1.0) < 0.01)
        total_tilt += arr.shape[0]
    assert total_tilt >= 200


@requires_weights
def test_real_scores_on_russian_phrases(runner: System1Runner):
    texts = [
        "спасибо тебе огромное за помощь, я тебе очень благодарен",
        "смету согласовали с заказчиком, завтра сдаём отчёт руководителю в офисе",
        "завтра коллоквиум и экзамен в университете, учим конспекты лекций",
    ]
    scores = runner.score_batch(texts)
    assert len(scores) == 3
    assert scores[0]["emo:gratitude"] > 0.8
    # Argmax tilt class.
    tilt_keys = ["tilt:work", "tilt:study", "tilt:friendly", "tilt:gaming", "tilt:smalltalk"]
    assert max(tilt_keys, key=lambda k: scores[1][k]) == "tilt:work"
    assert max(tilt_keys, key=lambda k: scores[2][k]) == "tilt:study"
    assert len(scores[0]) == 56  # 28 emo + 5 tilt + 8 style + 10 topic + 5 manner
    for row in scores:
        for k, v in row.items():
            assert 0.0 <= v <= 1.0, (k, v)
        m_sum = sum(v for k, v in row.items() if k.startswith("manner:"))
        assert abs(m_sum - 1.0) < 1e-3


@requires_weights
def test_real_manner_scores_on_unseen_phrases(runner: System1Runner):
    texts = [
        "окей, годится",
        "пришли мне адрес и код от домофона",
        "я сегодня прошёл через парк мимо старой оранжереи и заметил, что клёны уже почти полностью пожелтели, хотя воздух ещё достаточно тёплый для конца октября и листья лежат ровным золотистым слоем",
    ]
    expected = ["manner:short_burst", "manner:direct_business", "manner:long_detail"]
    scores = runner.score_batch(texts)
    for row, exp_key in zip(scores, expected):
        m_scores = {k: v for k, v in row.items() if k.startswith("manner:")}
        assert max(m_scores, key=lambda k: m_scores[k]) == exp_key


@requires_weights
def test_real_queue_end_to_end_with_models(tmp_path, monkeypatch, runner: System1Runner):
    flags = tmp_path / "flags.json"
    flags.write_text(
        json.dumps({"soundtrack": False, "serverNlp": True, "links": False}),
        encoding="utf-8",
    )
    monkeypatch.setenv("FLAGS_PATH", str(flags))
    manager = AiQueueManager(
        score_batch=runner.score_batch,
        micro_batch_size=16,
        load_monitor=_FixedLowLoad(),
    )
    app = create_app(ai_queue=manager)
    client = TestClient(app, client=("127.0.0.1", 50000))
    items = [
        {"i": idx, "text": f"спасибо огромное, очень благодарен тебе за поддержку номер {idx}", "author": f"enc{idx}"}
        for idx in range(12)
    ]
    try:
        r = client.post("/api/ai/jobs", json={"items": items})
        assert r.status_code == 200
        body = r.json()
        with client.stream(
            "GET", f"/api/ai/jobs/{body['id']}/events", headers={"X-Job-Token": body["token"]}
        ) as resp:
            assert resp.status_code == 200
            lines = [json.loads(line) for line in resp.iter_lines() if line.strip()]
        results = [e for e in lines if e["type"] == "result"]
        assert len(results) == 12
        assert all(e["scores"]["emo:gratitude"] > 0.5 for e in results)
        assert lines[-1] == {"type": "done", "sampleSize": 12}
    finally:
        manager.shutdown()
