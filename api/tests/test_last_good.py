import asyncio
from datetime import timedelta
from typing import Any

import pytest

from app import store as store_module
from app.pg import SCHEMA_STATEMENTS
from app.service import MESSAGES, STALE_HEADER
from app.store import LastGood, PostgresStore
from tests.support import FIXTURE_NOW, MemoryStore, open_api, respond


def origin_down(url: str) -> Any:
    return respond(500)


class TestSaving:
    def test_good_response_is_saved_at_most_once_every_10_minutes_per_key(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            api.get("/api/v1/standings")
            api.get("/api/v1/standings")
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=9, seconds=59)
            api.get("/api/v1/standings")
            assert memory.saves == [("standings", "")]
            api.clock[0] = FIXTURE_NOW + timedelta(minutes=10)
            api.get("/api/v1/standings")
            assert memory.saves == [("standings", ""), ("standings", "")]

    def test_key_is_operation_plus_parameters(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            api.get("/api/v1/scoreboard?date=20261124")
            api.get("/api/v1/scoreboard?date=20261125")
            api.get("/api/v1/players/4278073")
            api.get("/api/v1/teams/25/roster")
        assert memory.saves == [
            ("scoreboard", "date=20261124"),
            ("scoreboard", "date=20261125"),
            ("athlete", "id=4278073"),
            ("roster", "team=25"),
        ]

    def test_saves_the_normalized_body(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            body = api.get("/api/v1/teams").json()
        assert memory.rows[("teams", "")][0] == body

    def test_errors_and_search_are_never_saved(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            api.get("/api/v1/seasons/1990")
            api.get("/api/v1/search?q=curry")
        with open_api(lambda url: respond(404), store=memory) as api:
            api.get("/api/v1/players/999")
        assert memory.saves == []

    def test_broken_database_never_breaks_a_good_response(self) -> None:
        with open_api(store=MemoryStore(broken=True)) as api:
            res = api.get("/api/v1/standings")
            assert res.status_code == 200
            assert api.logs == ["[api/v1] op=standings last_good save failed: ConnectionError"]

    def test_slow_database_is_cut_by_the_deadline(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(store_module, "DB_TIMEOUT_S", 0.05)

        class SlowStore(MemoryStore):
            async def save(self, op: str, params: str, body: Any, saved_at: Any) -> None:
                await asyncio.sleep(5)

        with open_api(store=SlowStore()) as api:
            assert api.get("/api/v1/standings").status_code == 200
            assert api.logs == ["[api/v1] op=standings last_good save failed: TimeoutError"]


class TestServingStale:
    def test_origin_failure_serves_last_good_with_its_date(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            good = api.get("/api/v1/standings").json()
        with open_api(origin_down, store=memory) as api:
            api.clock[0] = FIXTURE_NOW + timedelta(hours=2)
            res = api.get("/api/v1/standings")
            assert res.status_code == 200
            assert res.json() == good
            assert res.headers[STALE_HEADER] == "2026-11-25T20:00:00.000Z"
            assert res.headers["cache-control"] == "public, max-age=0, s-maxage=60"
            assert api.logs == [
                "[api/v1] op=standings origin failure: status 500",
                "[api/v1] op=standings serving last good from 2026-11-25T20:00:00.000Z",
            ]

    def test_copy_is_per_parameters(self) -> None:
        memory = MemoryStore()
        with open_api(store=memory) as api:
            api.get("/api/v1/scoreboard?date=20261124")
        with open_api(origin_down, store=memory) as api:
            assert api.get("/api/v1/scoreboard?date=20261124").status_code == 200
            assert api.get("/api/v1/scoreboard?date=20261125").status_code == 502

    def test_without_copy_it_is_still_502(self) -> None:
        with open_api(origin_down, store=MemoryStore()) as api:
            res = api.get("/api/v1/news")
            assert res.status_code == 502
            assert res.json() == {"error": MESSAGES["origin"]}
            assert STALE_HEADER.lower() not in res.headers

    def test_without_database_it_is_502(self) -> None:
        with open_api(origin_down) as api:
            assert api.get("/api/v1/news").status_code == 502

    def test_broken_database_on_failure_is_502_and_logged(self) -> None:
        with open_api(origin_down, store=MemoryStore(broken=True)) as api:
            assert api.get("/api/v1/news").status_code == 502
            assert api.logs[-1] == "[api/v1] op=news last_good load failed: ConnectionError"

    def test_not_found_and_bad_parameters_never_fall_back(self) -> None:
        memory = MemoryStore()
        memory.rows[("athlete", "id=999")] = ({"x": 1}, FIXTURE_NOW)
        with open_api(lambda url: respond(404), store=memory) as api:
            assert api.get("/api/v1/players/999").status_code == 404
            assert api.get("/api/v1/players/0999").status_code == 400


class FakeConnection:
    def __init__(self, executed: list[str], fail_on_ddl: bool = False) -> None:
        self.executed = executed
        self.fail_on_ddl = fail_on_ddl

    async def __aenter__(self) -> "FakeConnection":
        return self

    async def __aexit__(self, *exc: object) -> None:
        return None

    async def execute(self, sql: str, params: Any = None) -> "FakeConnection":
        await asyncio.sleep(0)
        if self.fail_on_ddl and sql.startswith("create"):
            raise ConnectionError("sem permissão")
        self.executed.append(sql.split()[0])
        return self

    async def fetchone(self) -> Any:
        return None

    async def close(self) -> None:
        return None


class TestPostgresSchema:
    async def test_schema_is_created_once_per_process_even_with_concurrent_saves(self) -> None:
        executed: list[str] = []
        pg = PostgresStore("postgresql://user@localhost/db?sslmode=require")

        async def connect() -> FakeConnection:
            return FakeConnection(executed)

        pg._connect = connect  # type: ignore[method-assign]
        await asyncio.gather(*(pg.save("teams", "", [], FIXTURE_NOW) for _ in range(3)))
        await pg.save("news", "", [], FIXTURE_NOW)
        assert len(executed) - executed.count("insert") == len(SCHEMA_STATEMENTS)
        assert executed.count("insert") == 4

    async def test_schema_failure_is_retried_later_and_only_logged(self) -> None:
        executed: list[str] = []
        logs: list[str] = []
        pg = PostgresStore("postgresql://user@localhost/db")
        attempts = iter([True, False])

        async def connect() -> FakeConnection:
            return FakeConnection(executed, fail_on_ddl=next(attempts))

        pg._connect = connect  # type: ignore[method-assign]
        last_good = LastGood(pg, logs.append)
        await last_good.remember("teams", "", [], FIXTURE_NOW)
        assert logs == ["[api/v1] op=teams last_good save failed: ConnectionError"]
        await last_good.remember("news", "", [], FIXTURE_NOW)
        assert executed == [statement.split()[0] for statement in SCHEMA_STATEMENTS] + ["insert"]

    def test_without_database_url_there_is_no_store(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delenv("DATABASE_URL", raising=False)
        assert store_module.store_from_env() is None
        monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@host/db?sslmode=require")
        assert isinstance(store_module.store_from_env(), PostgresStore)
