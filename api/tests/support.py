"""
Suporte de teste (porta de tests/support): a API real roda sobre as respostas gravadas da ESPN
(tests/fixtures/manifest.json), com o httpx simulado. URL fora do manifesto responde 503, como uma origem fora do ar.
"""

import json
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient

from app.main import create_app
from tests.memory_groups import MemoryGroups

FIXTURES = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
API_FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""Respostas reais gravadas por scripts/record_fixtures.py para as operações novas da v2."""
FIXTURE_NOW = datetime(2026, 11, 25, 20, 0, tzinfo=UTC)
"""25/11/2026 17:00 em Brasília, dia da gravação das respostas."""

Override = Callable[[str], httpx.Response | None]


@cache
def manifest() -> dict[str, Any]:
    return json.loads((FIXTURES / "manifest.json").read_text(encoding="utf-8"))


@cache
def _fixture_bytes(file: str) -> bytes:
    return (FIXTURES / "espn" / file).read_bytes()


def fixture_json(file: str) -> Any:
    return json.loads(_fixture_bytes(file))


def fixture_for(url: str) -> Any:
    return fixture_json(manifest()["entries"][url]["file"])


@cache
def api_manifest() -> dict[str, Any]:
    return json.loads((API_FIXTURES / "manifest.json").read_text(encoding="utf-8"))


def api_fixture_json(file: str) -> Any:
    return json.loads((API_FIXTURES / "espn" / file).read_text(encoding="utf-8"))


def api_fixtures(url: str) -> httpx.Response | None:
    """Override que responde com as gravações da v2; o resto cai nas fixtures do v1."""
    entry = api_manifest()["entries"].get(url)
    return None if entry is None else httpx.Response(200, json=api_fixture_json(entry["file"]))


def respond(status: int, body: Any = None) -> httpx.Response:
    return httpx.Response(status, json={} if body is None else body)


@dataclass
class FakeOrigin:
    override: Override | None = None
    calls: list[str] = field(default_factory=list)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.calls.append(url)
        if self.override is not None:
            replaced = self.override(url)
            if replaced is not None:
                return replaced
        entry = manifest()["entries"].get(url)
        if entry is None:
            return respond(503, {"error": "fixture ausente"})
        return httpx.Response(entry.get("status", 200), content=_fixture_bytes(entry["file"]))


@dataclass
class MemoryStore(MemoryGroups):
    rows: dict[tuple[str, str], tuple[Any, datetime]] = field(default_factory=dict)
    saves: list[tuple[str, str]] = field(default_factory=list)
    votes: dict[tuple[str, str], str] = field(default_factory=dict)
    rates: dict[tuple[str, datetime], int] = field(default_factory=dict)
    broken: bool = False

    def _check(self) -> None:
        if self.broken:
            raise ConnectionError("banco fora")

    async def poll_counts(self, game_id: str) -> tuple[int, int]:
        self._check()
        sides = [side for (game, _), side in self.votes.items() if game == game_id]
        return sides.count("home"), sides.count("away")

    async def poll_vote(self, game_id: str, device: str, side: str) -> None:
        self._check()
        self.votes[(game_id, device)] = side

    async def rate_hit(self, bucket: str, window_start: datetime) -> int:
        self._check()
        self.rates[(bucket, window_start)] = self.rates.get((bucket, window_start), 0) + 1
        return self.rates[(bucket, window_start)]

    async def load(self, op: str, params: str) -> tuple[Any, datetime] | None:
        if self.broken:
            raise ConnectionError("banco fora")
        return self.rows.get((op, params))

    async def save(self, op: str, params: str, body: Any, saved_at: datetime) -> None:
        if self.broken:
            raise ConnectionError("banco fora")
        self.saves.append((op, params))
        self.rows[(op, params)] = (json.loads(json.dumps(body)), saved_at)


@dataclass
class Api:
    http: TestClient
    origin: FakeOrigin
    logs: list[str]
    clock: list[datetime]

    def get(self, path: str, **kwargs: Any) -> httpx.Response:
        return self.http.get(path, **kwargs)


@contextmanager
def open_api(
    override: Override | None = None,
    store: Any = None,
    transport: httpx.AsyncBaseTransport | None = None,
    now: datetime = FIXTURE_NOW,
    push_transport: httpx.AsyncBaseTransport | None = None,
    google_transport: httpx.AsyncBaseTransport | None = None,
    base_url: str = "http://testserver",
) -> Iterator[Api]:
    origin = FakeOrigin(override)
    logs: list[str] = []
    clock = [now]
    app = create_app(
        transport=transport or httpx.MockTransport(origin),
        now=lambda: clock[0],
        log=logs.append,
        database=lambda: store,
        push_transport=push_transport,
        google_transport=google_transport,
    )
    with TestClient(app, raise_server_exceptions=False, base_url=base_url) as http:
        yield Api(http, origin, logs, clock)
