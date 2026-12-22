from __future__ import annotations

import json
import os
from pathlib import Path

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict

DEFAULT_FLAGS_PATH = Path(__file__).resolve().parents[2] / "flags.json"


class ConfigFlags(BaseModel):
    model_config = ConfigDict(extra="forbid")

    soundtrack: bool = False
    serverNlp: bool = False
    links: bool = False


def load_flags() -> ConfigFlags:
    path = Path(os.environ.get("FLAGS_PATH", DEFAULT_FLAGS_PATH))
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return ConfigFlags()
    return ConfigFlags.model_validate(raw)


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/api/config", response_model=ConfigFlags)
def get_config() -> ConfigFlags:
    return load_flags()
