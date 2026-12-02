"""
Postgres da API: "último dado bom" (a resposta normalizada boa de cada operação, devolvida quando a ESPN falha)
e os votos da enquete. Sem `DATABASE_URL` não há banco. Erro de banco nunca derruba uma resposta da ESPN.
"""

import asyncio
import os
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any, Protocol

from psycopg.types.json import Jsonb

from app.accounts.sql import AccountSql, AccountStore
from app.challenge.sql import ChallengeSql, ChallengeStore
from app.groups.sql import GroupSql, GroupStore
from app.push.sql import PushSql, PushStore

SAVE_INTERVAL = timedelta(minutes=10)
DB_TIMEOUT_S = 3.0
MAX_TRACKED_KEYS = 4096

_UPSERT = """insert into garrafao.last_good (op, params, body, saved_at)
values (%s, %s, %s, %s)
on conflict (op, params) do update set body = excluded.body, saved_at = excluded.saved_at
where garrafao.last_good.saved_at <= excluded.saved_at - interval '10 minutes'"""

_SELECT = "select body, saved_at from garrafao.last_good where op = %s and params = %s"

_VOTE = """insert into garrafao.poll_votes (game_id, device, side) values (%s, %s, %s)
on conflict (game_id, device) do update set side = excluded.side, voted_at = now()"""

_COUNTS = "select side, count(*) from garrafao.poll_votes where game_id = %s group by side"

_RATE_HIT = """insert into garrafao.rate_limits (bucket, window_start, hits) values (%s, %s, 1)
on conflict (bucket, window_start) do update set hits = garrafao.rate_limits.hits + 1
returning hits"""

_RATE_PRUNE = "delete from garrafao.rate_limits where window_start < %s"
RATE_RETENTION = timedelta(hours=1)
RATE_PRUNE_INTERVAL = timedelta(minutes=10)


class LastGoodStore(Protocol):
    async def load(self, op: str, params: str) -> tuple[Any, datetime] | None: ...

    async def save(self, op: str, params: str, body: Any, saved_at: datetime) -> None: ...


class PollStore(Protocol):
    async def poll_counts(self, game_id: str) -> tuple[int, int]: ...

    async def poll_vote(self, game_id: str, device: str, side: str) -> None: ...


class RateStore(Protocol):
    async def rate_hit(self, bucket: str, window_start: datetime) -> int: ...


class Database(LastGoodStore, PollStore, RateStore, GroupStore, PushStore, AccountStore, ChallengeStore, Protocol):
    pass


class PostgresStore(GroupSql, PushSql, AccountSql, ChallengeSql):
    """Uma conexão curta por chamada (serverless). O esquema é garantido uma vez por processo, no primeiro uso."""

    def __init__(self, url: str) -> None:
        super().__init__(url)
        self._pruned_at: datetime | None = None

    async def load(self, op: str, params: str) -> tuple[Any, datetime] | None:
        async with await self._open() as conn:
            cursor = await conn.execute(_SELECT, (op, params))
            row = await cursor.fetchone()
        return None if row is None else (row[0], row[1])

    async def save(self, op: str, params: str, body: Any, saved_at: datetime) -> None:
        async with await self._open() as conn:
            await conn.execute(_UPSERT, (op, params, Jsonb(body), saved_at))

    async def poll_counts(self, game_id: str) -> tuple[int, int]:
        async with await self._open() as conn:
            cursor = await conn.execute(_COUNTS, (game_id,))
            rows = dict(await cursor.fetchall())
        return int(rows.get("home", 0)), int(rows.get("away", 0))

    async def poll_vote(self, game_id: str, device: str, side: str) -> None:
        async with await self._open() as conn:
            await conn.execute(_VOTE, (game_id, device, side))

    async def rate_hit(self, bucket: str, window_start: datetime) -> int:
        """Conta mais um acesso do balde na janela; a cada 10 min por processo apaga janelas com mais de 1 h."""
        async with await self._open() as conn:
            cursor = await conn.execute(_RATE_HIT, (bucket, window_start))
            row = await cursor.fetchone()
            if self._pruned_at is None or window_start - self._pruned_at >= RATE_PRUNE_INTERVAL:
                self._pruned_at = window_start
                await conn.execute(_RATE_PRUNE, (window_start - RATE_RETENTION,))
        return int(row[0]) if row else 0


class LastGood:
    """Grava no máximo uma vez a cada 10 min por chave (aqui e no SQL) e lê a cópia quando a origem falha."""

    def __init__(self, store: LastGoodStore | None, log: Callable[[str], None]) -> None:
        self._store = store
        self._log = log
        self._saved_at: dict[tuple[str, str], datetime] = {}

    @property
    def enabled(self) -> bool:
        return self._store is not None

    async def remember(self, op: str, params: str, body: Any, now: datetime) -> None:
        if self._store is None:
            return
        key = (op, params)
        last = self._saved_at.get(key)
        if last is not None and now - last < SAVE_INTERVAL:
            return
        if len(self._saved_at) >= MAX_TRACKED_KEYS:
            self._saved_at.clear()
        self._saved_at[key] = now
        try:
            async with asyncio.timeout(DB_TIMEOUT_S):
                await self._store.save(op, params, body, now)
        except Exception as error:
            self._log(f"[api/v1] op={op} last_good save failed: {type(error).__name__}")

    async def recall(self, op: str, params: str) -> tuple[Any, datetime] | None:
        if self._store is None:
            return None
        try:
            async with asyncio.timeout(DB_TIMEOUT_S):
                return await self._store.load(op, params)
        except Exception as error:
            self._log(f"[api/v1] op={op} last_good load failed: {type(error).__name__}")
            return None


def store_from_env() -> Database | None:
    url = os.environ.get("DATABASE_URL", "").strip()
    return PostgresStore(url) if url else None
