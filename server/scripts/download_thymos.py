"""Download Thymos model files into models/thymos with SHA-256 verification."""

from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = ROOT / "server" / "model_manifest.json"
TARGET_DIR = ROOT / "models" / "thymos"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(url) as response, tmp.open("wb") as handle:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
    tmp.replace(target)


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    for remote_name, meta in manifest["files"].items():
        target = TARGET_DIR / meta["target"]
        if target.exists():
            if target.stat().st_size == meta["size"] and sha256(target) == meta["sha256"]:
                print(f"ok (cached) {meta['target']}")
                continue
            target.unlink()
        print(f"downloading {remote_name} -> {target}")
        download(manifest["baseUrl"] + remote_name, target)
        actual_size = target.stat().st_size
        actual_sha = sha256(target)
        if actual_size != meta["size"] or actual_sha != meta["sha256"]:
            target.unlink()
            print(
                f"checksum mismatch for {remote_name}: "
                f"size={actual_size} sha256={actual_sha}",
                file=sys.stderr,
            )
            return 1
        print(f"verified {meta['target']} ({actual_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
