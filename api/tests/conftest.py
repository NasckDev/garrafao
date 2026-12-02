import asyncio
import sys
import tempfile
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest

from app.store import PostgresStore
from tests.support import Api, open_api

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


@pytest.fixture
def api() -> Iterator[Api]:
    with open_api() as harness:
        yield harness


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    """Postgres local efêmero (pgserver, grupo `integration`); sem ele, os testes que dependem disso são pulados."""
    pgserver: Any = pytest.importorskip("pgserver")
    server = pgserver.get_server(tempfile.mkdtemp(prefix="garrafao-pg-"), cleanup_mode="delete")
    try:
        yield server.get_uri()
    finally:
        server.cleanup()


@pytest.fixture
def store(database_url: str) -> PostgresStore:
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute("drop schema if exists garrafao cascade")
    return PostgresStore(database_url)
