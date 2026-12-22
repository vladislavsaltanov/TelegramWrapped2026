"""Spike S4: Thymos int8 ONNX latency and sanity check on CPU.

Run from the repository root:
    uv run --directory server --with tokenizers python scripts/spike_s4_thymos.py

`tokenizers` is spike-only here and is NOT in the project dependencies; the
question whether to add it (or use transformers) belongs to L4.
"""

from __future__ import annotations

import hashlib
import json
import os
import platform
import statistics
import sys
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "models" / "thymos"
MANIFEST_PATH = ROOT / "server" / "model_manifest.json"

SAMPLES = [
    "спасибо огромное, ты очень помог, правда",
    "как же меня бесит этот дедлайн и этот отчет",
    "ура, наконец-то катка, погнали в рейд",
    "мне очень грустно сегодня, даже не знаю почему",
    "ладно, завтра созвон в десять, не опаздывай",
    "ахахаха это лучшее что я видел за неделю",
    "я так волнуюсь перед экзаменом",
    "ну ты и гений, серьезно",
    "блин, опять эта лаба, ничего не работает",
    "доброе утро, как спалось?",
]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    import tokenizers
    from tokenizers import Padding, Tokenizer, Truncation

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    model_path = MODEL_DIR / "model_quantized.onnx"
    expected = manifest["files"]["onnx/model_quantized.onnx"]["sha256"]
    actual = sha256(model_path)
    if actual != expected:
        raise SystemExit(f"model sha256 mismatch: {actual} != {expected}")

    labels_meta = json.loads((MODEL_DIR / "labels.json").read_text(encoding="utf-8"))
    labels = labels_meta["labels"]
    thresholds = np.array(labels_meta["thresholds"], dtype=np.float32)
    max_length = int(labels_meta["max_length"])

    started = time.perf_counter()
    tokenizer = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
    tokenizer.truncation = Truncation(max_length=max_length)
    tokenizer.padding = Padding(pad_id=1, pad_token="<pad>")
    compiled = tokenizer.compile()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session = ort.InferenceSession(
        str(model_path), options, providers=["CPUExecutionProvider"]
    )
    load_ms = (time.perf_counter() - started) * 1000
    inputs = [i.name for i in session.get_inputs()]
    outputs = [o.name for o in session.get_outputs()]
    print(f"model: {manifest['model']} @ {manifest['revision'][:12]}")
    print(f"sha256: {actual}")
    print(f"tokenizers: {tokenizers.__version__}")
    print(f"cpu: {platform.processor() or platform.machine()} cores={os.cpu_count()}")
    print(f"threads: 2, max_length: {max_length}")
    print(f"inputs={inputs} outputs={outputs}")
    print(f"load (tokenizer+session): {load_ms:.0f} ms")

    def predict_batch(texts: list[str]) -> np.ndarray:
        encodings = compiled.encode_batch(texts)
        input_ids = np.array([e.ids for e in encodings], dtype=np.int64)
        attention_mask = np.array([e.attention_mask for e in encodings], dtype=np.int64)
        # The exported model output is already sigmoid probabilities.
        return np.asarray(
            session.run(None, {"input_ids": input_ids, "attention_mask": attention_mask})[0],
            dtype=np.float32,
        )

    # Warm-up, then single-item latency.
    predict_batch([SAMPLES[0]])
    single_times: list[float] = []
    for _ in range(15):
        t0 = time.perf_counter()
        predict_batch([SAMPLES[0]])
        single_times.append((time.perf_counter() - t0) * 1000)
    print(
        f"single item: median {statistics.median(single_times):.1f} ms "
        f"(min {min(single_times):.1f}, max {max(single_times):.1f})"
    )

    # Batch of 100 items (the /api/tone request cap), internal batch size 8.
    batch_texts = [SAMPLES[i % len(SAMPLES)] for i in range(100)]
    t0 = time.perf_counter()
    probs_all: list[np.ndarray] = []
    for start in range(0, len(batch_texts), 8):
        probs_all.append(predict_batch(batch_texts[start : start + 8]))
    batch_ms = (time.perf_counter() - t0) * 1000
    print(
        f"100 items (batch 8): {batch_ms:.0f} ms total, "
        f"{batch_ms / 100:.2f} ms/item"
    )

    print("\nsanity check on synthetic Russian messages (thresholds from labels.json):")
    probs = predict_batch(SAMPLES)
    for text, row in zip(SAMPLES, probs):
        active = [
            (labels[i], float(row[i]))
            for i in range(len(labels))
            if row[i] >= thresholds[i]
        ]
        active.sort(key=lambda item: -item[1])
        shown = ", ".join(f"{name}={score:.2f}" for name, score in active[:4]) or "(none)"
        print(f"- {text!r}: {shown}")

    print(
        "\nnot measured: quality on real Russian chat slang "
        "(needs owner's ~100 labeled messages), target VPS CPU latency."
    )


if __name__ == "__main__":
    main()
