"""Runtime for server System 1 NLP (Thymos 26M emotions + MiniLM-L12 embeddings + kNN banks).

No PyTorch, no transformers, no network calls. Weights are local files verified
at image build time (or by server/scripts/download_system1.py locally) and
loaded lazily in one shared instance on first inference.

scores keys returned per text:
- emo:<goemotion>    28 sigmoid probabilities from Thymos (0..1, independent)
- tilt:<code>        5 softmax shares over top-3 kNN against tilt phrase bank
- style:<code>       softmax shares over top-2 kNN against style bank (8 styles)
- topic:<code>       softmax shares over top-2 kNN against topic bank (10 topics)
- manner:<code>      softmax shares over top-4 kNN against manner bank (5 forms, 56 scores total)
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort
from tokenizers import Padding, Tokenizer, Truncation


def _default_models_dir() -> Path:
    env = os.environ.get("MODELS_DIR")
    if env:
        return Path(env)
    here = Path(__file__).resolve()
    for candidate in (here.parents[2] / "models", Path("/app/models")):
        if candidate.is_dir():
            return candidate
    return here.parents[2] / "models"


def _default_heads_path() -> Path:
    env = os.environ.get("MODEL_HEADS_PATH")
    if env:
        return Path(env)
    return Path(__file__).resolve().parent.parent / "model_heads.json"


def _softmax(z: np.ndarray) -> np.ndarray:
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)


def _make_session(path: Path, threads: int) -> ort.InferenceSession:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = max(1, threads)
    opts.inter_op_num_threads = 1
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def _make_compiled_tokenizer(path: Path, pad_id: int, max_len: int):
    tok = Tokenizer.from_file(str(path))
    tok.truncation = Truncation(max_length=max_len)
    tok.padding = Padding(pad_id=pad_id, pad_token="<pad>")
    return tok.compile()


class System1Runner:
    def __init__(
        self,
        *,
        models_dir: Path | None = None,
        heads_path: Path | None = None,
        threads: int | None = None,
    ) -> None:
        self.models_dir = Path(models_dir) if models_dir else _default_models_dir()
        self.heads_path = Path(heads_path) if heads_path else _default_heads_path()
        self.threads = max(
            1, int(threads or os.environ.get("AI_ONNX_THREADS", "2"))
        )
        self._loaded = False
        self._load_lock = threading.Lock()

    def _ensure_loaded(self) -> None:
        if self._loaded:
            return
        with self._load_lock:
            if self._loaded:
                return
            thymos_dir = self.models_dir / "thymos"
            emb_dir = self.models_dir / "system1"

            labels_meta = json.loads(
                (thymos_dir / "labels.json").read_text(encoding="utf-8")
            )
            self.emo_labels: list[str] = list(labels_meta["labels"])
            self.thymos_max_len = int(labels_meta.get("max_length", 96))
            self.thymos_session = _make_session(
                thymos_dir / "model_quantized.onnx", self.threads
            )
            self.thymos_tok = _make_compiled_tokenizer(
                thymos_dir / "tokenizer.json", 1, self.thymos_max_len
            )
            self.thymos_inputs = {i.name for i in self.thymos_session.get_inputs()}

            self.emb_session = _make_session(
                emb_dir / "model_quint8_avx2.onnx", self.threads
            )
            self.emb_tok = _make_compiled_tokenizer(
                emb_dir / "tokenizer.json", 0, 96
            )
            self.emb_inputs = {i.name for i in self.emb_session.get_inputs()}

            heads: dict[str, Any] = json.loads(
                self.heads_path.read_text(encoding="utf-8")
            )
            self.knn_k = int(heads.get("knnK", 3))
            self.tilt_temp = float(heads.get("tiltTemperature", 20.0))
            self.proto_temp = float(heads.get("protoTemperature", 20.0))

            self.tilt_classes: list[str] = list(heads["tiltClasses"])
            self.tilt_bank = np.asarray(
                [
                    vec
                    for cls in self.tilt_classes
                    for vec in heads["tiltPrototypes"][cls]
                ],
                dtype=np.float32,
            )
            self.tilt_sizes = [
                len(heads["tiltPrototypes"][cls]) for cls in self.tilt_classes
            ]
            # Pre-split contiguous slices per class to avoid index masks on hot path.
            self.tilt_slices: list[tuple[int, int]] = []
            offset = 0
            for size in self.tilt_sizes:
                self.tilt_slices.append((offset, offset + size))
                offset += size

            self.style_classes: list[str] = list(heads["styleClasses"])
            self.style_banks = [
                np.asarray(heads["stylePrototypes"][cls], dtype=np.float32)
                for cls in self.style_classes
            ]
            self.topic_classes: list[str] = list(heads["topicClasses"])
            self.topic_banks = [
                np.asarray(heads["topicPrototypes"][cls], dtype=np.float32)
                for cls in self.topic_classes
            ]
            self.manner_classes: list[str] = list(heads["mannerClasses"])
            self.manner_k = int(heads.get("mannerK", 4))
            self.manner_temp = float(heads.get("mannerTemperature", 20.0))
            self.manner_banks = [
                np.asarray(heads["mannerPrototypes"][cls], dtype=np.float32)
                for cls in self.manner_classes
            ]
            self._loaded = True

    def _embed(self, texts: list[str]) -> np.ndarray:
        encoded = self.emb_tok.encode_batch(texts)
        ids = np.array([x.ids for x in encoded], dtype=np.int64)
        mask = np.array([x.attention_mask for x in encoded], dtype=np.int64)
        feed: dict[str, np.ndarray] = {
            "input_ids": ids,
            "attention_mask": mask,
            "token_type_ids": np.array(
                [x.type_ids for x in encoded], dtype=np.int64
            ),
        }
        out = self.emb_session.run(
            None, {k: v for k, v in feed.items() if k in self.emb_inputs}
        )[0]
        arr = np.asarray(out, dtype=np.float32)
        fm = mask[:, :, None].astype(np.float32)
        pooled = (arr * fm).sum(axis=1) / np.clip(fm.sum(axis=1), 1e-9, None)
        return pooled / np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12, None)

    def _emotions(self, texts: list[str]) -> np.ndarray:
        encoded = self.thymos_tok.encode_batch(texts)
        ids = np.array([x.ids for x in encoded], dtype=np.int64)
        mask = np.array([x.attention_mask for x in encoded], dtype=np.int64)
        feed = {
            "input_ids": ids,
            "attention_mask": mask,
        }
        out = self.thymos_session.run(
            None, {k: v for k, v in feed.items() if k in self.thymos_inputs}
        )[0]
        arr = np.asarray(out, dtype=np.float32)
        if arr.min() < -1e-4 or arr.max() > 1.0 + 1e-4:
            arr = 1.0 / (1.0 + np.exp(-arr))
        return np.clip(arr, 0.0, 1.0)

    @staticmethod
    def _knn_scores(
        query: np.ndarray,
        banks: list[np.ndarray],
        k: int,
        temperature: float,
    ) -> np.ndarray:
        parts: list[np.ndarray] = []
        for bank in banks:
            sims = query @ bank.T
            kk = min(k, bank.shape[0])
            parts.append(np.sort(sims, axis=1)[:, -kk:].mean(axis=1))
        return _softmax(np.stack(parts, axis=1) * temperature)

    def score_batch(self, texts: list[str]) -> list[dict[str, float]]:
        if not texts:
            return []
        self._ensure_loaded()
        results: list[dict[str, float]] = []
        # Cap each ONNX call so memory and single-step latency stay bounded.
        step = 32
        for start in range(0, len(texts), step):
            chunk = texts[start : start + step]
            emo = self._emotions(chunk)
            emb = self._embed(chunk)

            tilt_scores = self._knn_scores(
                emb,
                [
                    self.tilt_bank[a:b]
                    for a, b in self.tilt_slices
                ],
                self.knn_k,
                self.tilt_temp,
            )
            style_scores = self._knn_scores(
                emb, self.style_banks, min(2, self.knn_k), self.proto_temp
            )
            topic_scores = self._knn_scores(
                emb, self.topic_banks, min(2, self.knn_k), self.proto_temp
            )
            manner_scores = self._knn_scores(
                emb, self.manner_banks, self.manner_k, self.manner_temp
            )

            for row in range(len(chunk)):
                scores: dict[str, float] = {}
                for j, label in enumerate(self.emo_labels):
                    scores[f"emo:{label}"] = round(
                        float(max(0.0, min(1.0, emo[row, j]))), 5
                    )
                for j, code in enumerate(self.tilt_classes):
                    scores[f"tilt:{code}"] = round(
                        float(max(0.0, min(1.0, tilt_scores[row, j]))), 5
                    )
                for j, code in enumerate(self.style_classes):
                    scores[f"style:{code}"] = round(
                        float(max(0.0, min(1.0, style_scores[row, j]))), 5
                    )
                for j, code in enumerate(self.topic_classes):
                    scores[f"topic:{code}"] = round(
                        float(max(0.0, min(1.0, topic_scores[row, j]))), 5
                    )
                for j, code in enumerate(self.manner_classes):
                    scores[f"manner:{code}"] = round(
                        float(max(0.0, min(1.0, manner_scores[row, j]))), 5
                    )
                results.append(scores)
        return results


_SHARED_RUNNER: System1Runner | None = None
_SHARED_LOCK = threading.Lock()


def get_system1_runner() -> System1Runner:
    global _SHARED_RUNNER
    with _SHARED_LOCK:
        if _SHARED_RUNNER is None:
            _SHARED_RUNNER = System1Runner()
        return _SHARED_RUNNER


def score_texts(texts: list[str]) -> list[dict[str, float]]:
    return get_system1_runner().score_batch(texts)
