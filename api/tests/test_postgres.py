"""
SQL real contra um Postgres local efêmero (pgserver, só no grupo `integration`):
  uv run --group integration pytest tests/test_postgres.py
Sem o pgserver instalado, estes testes são pulados. Nunca toca no banco de produção.
"""

import asyncio
import sys
import tempfile
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
import pytest

from app.groups.sql import CodeTaken, GameRow, GroupFull, GroupNotFound, NicknameTaken
from app.store import PostgresStore

pgserver = pytest.importorskip("pgserver")

NOW = datetime(2026, 11, 25, 20, 0, tzinfo=UTC)
HOME = {"id": "20", "abbr": "PHI"}
AWAY = {"id": "14", "abbr": "MIA"}


@pytest.fixture(scope="module")
def event_loop_policy() -> Any:
    if sys.platform == "win32":
        return asyncio.WindowsSelectorEventLoopPolicy()
    return asyncio.DefaultEventLoopPolicy()


@pytest.fixture(scope="module")
def database_url() -> Iterator[str]:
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


def game(game_id: str, start: datetime) -> GameRow:
    return GameRow(game_id, start.strftime("%Y%m%d"), start, HOME, AWAY, "scheduled")


async def test_schema_is_created_lazily_and_twice_is_harmless(store: PostgresStore, database_url: str) -> None:
    await store.save("teams", "", [{"id": "1"}], NOW)
    await PostgresStore(database_url).save("news", "", [], NOW)
    with psycopg.connect(database_url) as conn:
        tables = {
            row[0]
            for row in conn.execute("select table_name from information_schema.tables where table_schema = 'garrafao'")
        }
    assert tables == {"last_good", "poll_votes", "rate_limits", "groups", "members", "games", "picks", "push_subs"}


async def test_last_good_is_written_at_most_every_10_minutes(store: PostgresStore) -> None:
    await store.save("standings", "", {"v": 1}, NOW)
    await store.save("standings", "", {"v": 2}, NOW + timedelta(minutes=5))
    assert await store.load("standings", "") == ({"v": 1}, NOW)
    await store.save("standings", "", {"v": 3}, NOW + timedelta(minutes=10))
    assert await store.load("standings", "") == ({"v": 3}, NOW + timedelta(minutes=10))
    assert await store.load("standings", "x=1") is None


async def test_poll_vote_upsert_and_counts(store: PostgresStore) -> None:
    await store.poll_vote("1", "a", "home")
    await store.poll_vote("1", "b", "home")
    await store.poll_vote("1", "a", "away")
    await store.poll_vote("2", "a", "home")
    assert await store.poll_counts("1") == (1, 1)
    assert await store.poll_counts("9") == (0, 0)


async def test_rate_counter_counts_per_window_and_prunes(store: PostgresStore, database_url: str) -> None:
    assert [await store.rate_hit("b", NOW) for _ in range(3)] == [1, 2, 3]
    assert await store.rate_hit("b", NOW + timedelta(seconds=60)) == 1
    await store.rate_hit("c", NOW + timedelta(hours=2))
    with psycopg.connect(database_url) as conn:
        windows = conn.execute("select bucket, window_start from garrafao.rate_limits order by window_start").fetchall()
    assert windows == [("c", NOW + timedelta(hours=2))]


async def test_group_lifecycle(store: PostgresStore) -> None:
    group, owner = await store.create_group("A" * 16, "Grupo", "Ale", b"h1" * 16)
    with pytest.raises(CodeTaken):
        await store.create_group("A" * 16, "Outro", "Bia", b"h2" * 16)
    _, friend = await store.join_group("A" * 16, "Bia", b"h3" * 16, 50)
    with pytest.raises(NicknameTaken):
        await store.join_group("A" * 16, "ALE", b"h4" * 16, 50)
    with pytest.raises(GroupNotFound):
        await store.join_group("Z" * 16, "Caio", b"h5" * 16, 50)
    with pytest.raises(GroupFull):
        await store.join_group("A" * 16, "Caio", b"h6" * 16, 2)
    found = await store.group_members("A" * 16)
    assert found is not None
    assert found[0] == group and [(m.id, m.nickname, m.token_hash) for m in found[1]] == [
        (owner.id, "Ale", b"h1" * 16),
        (friend.id, "Bia", b"h3" * 16),
    ]
    assert await store.group_members("Z" * 16) is None


async def test_concurrent_joins_respect_the_member_limit(store: PostgresStore) -> None:
    await store.create_group("C" * 16, "Grupo", "Ale", b"x" * 32)
    results = await asyncio.gather(
        *(store.join_group("C" * 16, f"m{i}", bytes([i]) * 32, 3) for i in range(6)), return_exceptions=True
    )
    assert sum(1 for r in results if not isinstance(r, Exception)) == 2
    assert all(isinstance(r, GroupFull) for r in results if isinstance(r, Exception))


async def test_picks_ranking_pending_and_settlement(store: PostgresStore) -> None:
    group, ale = await store.create_group("P" * 16, "Grupo", "Ale", b"a" * 32)
    _, bia = await store.join_group("P" * 16, "Bia", b"b" * 32, 50)
    other, caio = await store.create_group("Q" * 16, "Outro", "Caio", b"c" * 32)
    await store.save_game(game("10", NOW - timedelta(hours=5)))
    await store.save_game(game("11", NOW + timedelta(hours=5)))
    await store.save_pick(ale.id, "10", "home")
    await store.save_pick(ale.id, "10", "away")
    await store.save_pick(bia.id, "10", "home")
    await store.save_pick(ale.id, "11", "home")
    await store.save_pick(caio.id, "10", "away")

    picks = await store.day_picks(group.id, ["10", "11"])
    assert sorted((p.member_id, p.game_id, p.side) for p in picks) == [
        (ale.id, "10", "away"),
        (ale.id, "11", "home"),
        (bia.id, "10", "home"),
    ]
    assert await store.day_picks(group.id, []) == []
    assert [g.game_id for g in await store.pending_games(NOW, 10, group.id)] == ["10"]
    assert [g.game_id for g in await store.pending_games(NOW, 10, None)] == ["10"]
    assert await store.pending_games(NOW - timedelta(hours=6), 10, None) == []

    await store.settle_game("10", "final", "away", NOW)
    await store.settle_game("10", "final", "home", NOW + timedelta(hours=1))
    await store.save_game(game("10", NOW + timedelta(days=1)))
    assert await store.pending_games(NOW, 10, None) == []
    ranking = {r.nickname: (r.picks, r.hits) for r in await store.ranking(group.id)}
    assert ranking == {"Ale": (2, 1), "Bia": (1, 0)}
    assert {r.nickname: r.hits for r in await store.ranking(other.id)} == {"Caio": 1}


async def test_leaving_cascades_picks_and_drops_the_empty_group(store: PostgresStore, database_url: str) -> None:
    group, ale = await store.create_group("L" * 16, "Grupo", "Ale", b"a" * 32)
    _, bia = await store.join_group("L" * 16, "Bia", b"b" * 32, 50)
    await store.save_game(game("20", NOW))
    await store.save_pick(bia.id, "20", "home")
    await store.leave_group(group.id, bia.id)
    assert await store.day_picks(group.id, ["20"]) == []
    await store.leave_group(group.id + 999, ale.id)
    assert await store.group_members("L" * 16) is not None
    await store.leave_group(group.id, ale.id)
    assert await store.group_members("L" * 16) is None


async def test_push_subscriptions(store: PostgresStore) -> None:
    device = "6f1c1e9a-1d2b-4c3d-8e4f-5a6b7c8d9e0f"
    await store.save_subscription("https://fcm.googleapis.com/a", "k1", "s1", ["PHI", "MIA"], device)
    await store.save_subscription("https://fcm.googleapis.com/a", "k2", "s2", ["BOS"], device)
    await store.save_subscription("https://web.push.apple.com/b", "k3", "s3", ["PHI"], device)
    found = await store.subscriptions_to_notify("20261125", ["PHI", "MIA"], 10)
    assert [(s.endpoint, s.p256dh, s.teams) for s in found] == [("https://web.push.apple.com/b", "k3", ["PHI"])]
    await store.mark_notified("https://web.push.apple.com/b", "20261125", NOW)
    assert await store.subscriptions_to_notify("20261125", ["PHI"], 10) == []
    assert len(await store.subscriptions_to_notify("20261126", ["PHI", "BOS"], 10)) == 2
    await store.delete_subscription("https://fcm.googleapis.com/a")
    assert len(await store.subscriptions_to_notify("20261126", ["BOS"], 10)) == 0


async def test_hostile_text_is_stored_as_data(store: PostgresStore) -> None:
    evil = "Robert'); DROP TABLE garrafao.members;--"
    await store.create_group("E" * 16, evil, evil, b"e" * 32)
    found = await store.group_members("E" * 16)
    assert found is not None and found[0].name == evil and found[1][0].nickname == evil
