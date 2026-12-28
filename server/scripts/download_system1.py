"""Download System 1 models (Thymos 26M + MiniLM multilingual L12 int8) with SHA-256 verification.

Locally (from repo root):
    python server/scripts/download_system1.py

Inside Docker (context ./server, WORKDIR /app):
    python scripts/download_system1.py --manifest-dir /app --out-dir /app/models

Flags --manifest-dir and --out-dir also read env MANIFEST_DIR and MODELS_DIR.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVER_DIR = Path(__file__).resolve().parents[1]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(url, timeout=180) as response, tmp.open("wb") as handle:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
    tmp.replace(target)


def sync_manifest(manifest_path: Path, target_dir: Path) -> int:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for remote_name, meta in manifest["files"].items():
        target = target_dir / meta["target"]
        if target.exists():
            if target.stat().st_size == meta["size"] and sha256(target) == meta["sha256"]:
                print(f"ok (cached) {target.name}", flush=True)
                continue
            target.unlink()
        print(f"downloading {remote_name} -> {target}", flush=True)
        download(manifest["baseUrl"] + remote_name, target)
        actual_size = target.stat().st_size
        actual_sha = sha256(target)
        if actual_size != meta["size"] or actual_sha != meta["sha256"]:
            target.unlink()
            print(
                f"checksum mismatch for {remote_name}: size={actual_size} sha256={actual_sha}",
                file=sys.stderr,
            )
            return 1
        print(f"verified {target.name} ({actual_size} bytes)", flush=True)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest-dir",
        type=Path,
        default=Path(os.environ.get("MANIFEST_DIR", str(SERVER_DIR))),
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(os.environ.get("MODELS_DIR", str(ROOT / "models"))),
    )
    args = parser.parse_args()

    for manifest_name, folder in (
        ("model_manifest.json", "thymos"),
        ("model_manifest_system1.json", "system1"),
    ):
        code = sync_manifest(args.manifest_dir / manifest_name, args.out_dir / folder)
        if code != 0:
            return code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
