"""
Aplica as migrações de api/migrations em ordem, uma vez cada, registrando em garrafao.schema_migrations.
Uso (a partir de api/): DATABASE_URL=... uv run python -m scripts.migrate [--dry-run]
"""

import os
import sys
from pathlib import Path

import psycopg

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
_REGISTRY = """create table if not exists garrafao.schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
)"""


def migration_files() -> list[Path]:
    return sorted(MIGRATIONS.glob("*.sql"))


def pending(applied: set[str]) -> list[Path]:
    return [path for path in migration_files() if path.name not in applied]


def main(argv: list[str]) -> int:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        print("DATABASE_URL ausente: nada a fazer.", file=sys.stderr)
        return 1
    dry_run = "--dry-run" in argv
    with psycopg.connect(url) as conn:
        with conn.transaction():
            conn.execute("create schema if not exists garrafao")
            conn.execute(_REGISTRY)
        applied = {row[0] for row in conn.execute("select name from garrafao.schema_migrations")}
        for path in pending(applied):
            if dry_run:
                print(f"pendente: {path.name}")
                continue
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("insert into garrafao.schema_migrations (name) values (%s)", (path.name,))
            print(f"aplicada: {path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
