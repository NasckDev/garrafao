"""Grava api/openapi.json (chaves ordenadas, estável). Uso (em api/): uv run python -m scripts.export_openapi"""

import json
from pathlib import Path

from app.main import create_app

OUTPUT = Path(__file__).resolve().parents[1] / "openapi.json"


def render() -> str:
    return json.dumps(create_app(database=lambda: None).openapi(), indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def main() -> None:
    OUTPUT.write_text(render(), encoding="utf-8", newline="\n")
    print(f"gravado: {OUTPUT.name}")


if __name__ == "__main__":
    main()
