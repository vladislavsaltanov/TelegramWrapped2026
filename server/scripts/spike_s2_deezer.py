"""Spike S2: Deezer public API from the target VPS.

Run on the VPS from server/:
    uv run python scripts/spike_s2_deezer.py

No API key is used. Sends only public search/track requests and prints a
metadata-only summary; no secrets and no chat data.
"""

from __future__ import annotations

import json
import time

import httpx

BASE = "https://api.deezer.com"
QUERIES = ["кино", "rammstein", "test"]
TRACK_IDS = ["3135556", "3606516042"]


def main() -> None:
    with httpx.Client(timeout=15.0) as client:
        for query in QUERIES:
            response = client.get(f"{BASE}/search/track", params={"q": query, "limit": 3})
            payload = response.json()
            items = payload.get("data", []) if isinstance(payload, dict) else []
            print(f"search q={query!r} status={response.status_code} error={payload.get('error') if isinstance(payload, dict) else None}")
            for item in items[:3]:
                print(
                    "  "
                    + json.dumps(
                        {
                            "id": item.get("id"),
                            "title": item.get("title_short") or item.get("title"),
                            "artist": (item.get("artist") or {}).get("name"),
                            "readable": item.get("readable"),
                            "preview": bool(item.get("preview")),
                        },
                        ensure_ascii=False,
                    )
                )

        for track_id in TRACK_IDS:
            response = client.get(f"{BASE}/track/{track_id}")
            payload = response.json()
            print(
                f"track {track_id} status={response.status_code} "
                + json.dumps(
                    {
                        "error": payload.get("error") if isinstance(payload, dict) else None,
                        "readable": payload.get("readable") if isinstance(payload, dict) else None,
                        "preview": bool(payload.get("preview")) if isinstance(payload, dict) else None,
                        "title": payload.get("title_short") if isinstance(payload, dict) else None,
                        "artist": (payload.get("artist") or {}).get("name")
                        if isinstance(payload, dict)
                        else None,
                    },
                    ensure_ascii=False,
                )
            )

        # Burst: 45 search requests as fast as possible; report errors (code 4 = quota).
        started = time.perf_counter()
        statuses: dict[int, int] = {}
        error_codes: dict[str, int] = {}
        for _ in range(45):
            response = client.get(f"{BASE}/search/track", params={"q": "test", "limit": 1})
            statuses[response.status_code] = statuses.get(response.status_code, 0) + 1
            try:
                payload = response.json()
            except ValueError:
                payload = {}
            if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
                code = str(payload["error"].get("code"))
                error_codes[code] = error_codes.get(code, 0) + 1
        elapsed = time.perf_counter() - started
        print(
            "burst: "
            + json.dumps(
                {
                    "requests": 45,
                    "seconds": round(elapsed, 2),
                    "statuses": statuses,
                    "error_codes": error_codes,
                }
            )
        )


if __name__ == "__main__":
    main()
