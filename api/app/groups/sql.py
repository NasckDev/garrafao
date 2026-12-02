"""Acesso ao Postgres dos palpites em grupo. Todo SQL é parametrizado; a regra fica em app/groups/service.py."""

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from app.pg import PgBase


@dataclass(frozen=True)
class Group:
    id: int
    code: str
    name: str


@dataclass(frozen=True)
class Member:
    id: int
    nickname: str
    token_hash: bytes
    user_id: UUID | None = None


@dataclass(frozen=True)
class GameRow:
    game_id: str
    day: str
    start_at: datetime
    home: dict[str, Any]
    away: dict[str, Any]
    status: str
    winner: str | None = None
    settled_at: datetime | None = None


@dataclass(frozen=True)
class RankRow:
    member_id: int
    nickname: str
    picks: int
    hits: int


@dataclass(frozen=True)
class PickRow:
    member_id: int
    game_id: str
    side: str


class CodeTaken(Exception):
    pass


class NicknameTaken(Exception):
    pass


class GroupFull(Exception):
    pass


class GroupNotFound(Exception):
    pass


class GroupStore(Protocol):
    async def create_group(
        self, code: str, name: str, nickname: str, token_hash: bytes, user_id: UUID | None = None
    ) -> tuple[Group, Member]: ...

    async def join_group(
        self, code: str, nickname: str, token_hash: bytes, max_members: int, user_id: UUID | None = None
    ) -> tuple[Group, Member]: ...

    async def group_members(self, code: str) -> tuple[Group, list[Member]] | None: ...

    async def leave_group(self, group_id: int, member_id: int) -> None: ...

    async def save_game(self, game: GameRow) -> None: ...

    async def save_pick(self, member_id: int, game_id: str, side: str) -> None: ...

    async def day_picks(self, group_id: int, game_ids: list[str]) -> list[PickRow]: ...

    async def ranking(self, group_id: int) -> list[RankRow]: ...

    async def pending_games(self, before: datetime, limit: int, group_id: int | None) -> list[GameRow]: ...

    async def settle_game(self, game_id: str, status: str, winner: str | None, settled_at: datetime) -> None: ...


_GAME_COLUMNS = "g.game_id, g.day, g.start_at, g.home, g.away, g.status, g.winner, g.settled_at"

_SAVE_GAME = """insert into garrafao.games (game_id, day, start_at, home, away, status)
values (%s, %s, %s, %s, %s, %s)
on conflict (game_id) do update set day = excluded.day, start_at = excluded.start_at, home = excluded.home,
  away = excluded.away, status = excluded.status
where garrafao.games.settled_at is null"""

_SAVE_PICK = """insert into garrafao.picks (member_id, game_id, side) values (%s, %s, %s)
on conflict (member_id, game_id) do update set side = excluded.side, made_at = now()"""

_DAY_PICKS = """select p.member_id, p.game_id, p.side from garrafao.picks p
join garrafao.members m on m.id = p.member_id
where m.group_id = %s and p.game_id = any(%s)"""

_RANKING = """select m.id, m.nickname, count(p.game_id),
  count(p.game_id) filter (where g.winner is not null and g.winner = p.side)
from garrafao.members m
left join garrafao.picks p on p.member_id = m.id
left join garrafao.games g on g.game_id = p.game_id
where m.group_id = %s
group by m.id, m.nickname
order by m.id"""

_PENDING = f"""select {_GAME_COLUMNS} from garrafao.games g
where g.settled_at is null and g.start_at <= %s and exists (
  select 1 from garrafao.picks p join garrafao.members m on m.id = p.member_id
  where p.game_id = g.game_id and (%s::bigint is null or m.group_id = %s::bigint)
)
order by g.start_at
limit %s"""


def _game(row: tuple[Any, ...]) -> GameRow:
    return GameRow(*row)


class GroupSql(PgBase):
    """Métodos de palpites do PostgresStore."""

    async def create_group(
        self, code: str, name: str, nickname: str, token_hash: bytes, user_id: UUID | None = None
    ) -> tuple[Group, Member]:
        async with await self._open() as conn, conn.transaction():
            try:
                cursor = await conn.execute(
                    "insert into garrafao.groups (code, name) values (%s, %s) returning id", (code, name)
                )
            except psycopg.errors.UniqueViolation:
                raise CodeTaken() from None
            group_id = (await cursor.fetchone())[0]
            cursor = await conn.execute(
                """insert into garrafao.members (group_id, nickname, token_hash, user_id)
                values (%s, %s, %s, %s) returning id""",
                (group_id, nickname, token_hash, user_id),
            )
            member_id = (await cursor.fetchone())[0]
        return Group(group_id, code, name), Member(member_id, nickname, token_hash, user_id)

    async def join_group(
        self, code: str, nickname: str, token_hash: bytes, max_members: int, user_id: UUID | None = None
    ) -> tuple[Group, Member]:
        async with await self._open() as conn, conn.transaction():
            cursor = await conn.execute(
                "select id, code, name from garrafao.groups where code = %s for update", (code,)
            )
            row = await cursor.fetchone()
            if row is None:
                raise GroupNotFound()
            group = Group(*row)
            cursor = await conn.execute("select count(*) from garrafao.members where group_id = %s", (group.id,))
            if (await cursor.fetchone())[0] >= max_members:
                raise GroupFull()
            try:
                cursor = await conn.execute(
                    """insert into garrafao.members (group_id, nickname, token_hash, user_id)
                    values (%s, %s, %s, %s) returning id""",
                    (group.id, nickname, token_hash, user_id),
                )
            except psycopg.errors.UniqueViolation:
                raise NicknameTaken() from None
            member_id = (await cursor.fetchone())[0]
        return group, Member(member_id, nickname, token_hash, user_id)

    async def group_members(self, code: str) -> tuple[Group, list[Member]] | None:
        async with await self._open() as conn:
            cursor = await conn.execute(
                """select g.id, g.code, g.name, m.id, m.nickname, m.token_hash, m.user_id from garrafao.groups g
                left join garrafao.members m on m.group_id = g.id where g.code = %s order by m.id""",
                (code,),
            )
            rows = await cursor.fetchall()
        if not rows:
            return None
        group = Group(*rows[0][:3])
        return group, [Member(row[3], row[4], bytes(row[5]), row[6]) for row in rows if row[3] is not None]

    async def leave_group(self, group_id: int, member_id: int) -> None:
        async with await self._open() as conn, conn.transaction():
            await conn.execute("delete from garrafao.members where id = %s and group_id = %s", (member_id, group_id))
            await conn.execute(
                """delete from garrafao.groups g where g.id = %s
                and not exists (select 1 from garrafao.members m where m.group_id = g.id)""",
                (group_id,),
            )

    async def save_game(self, game: GameRow) -> None:
        async with await self._open() as conn:
            await conn.execute(
                _SAVE_GAME,
                (game.game_id, game.day, game.start_at, Jsonb(game.home), Jsonb(game.away), game.status),
            )

    async def save_pick(self, member_id: int, game_id: str, side: str) -> None:
        async with await self._open() as conn:
            await conn.execute(_SAVE_PICK, (member_id, game_id, side))

    async def day_picks(self, group_id: int, game_ids: list[str]) -> list[PickRow]:
        if not game_ids:
            return []
        async with await self._open() as conn:
            cursor = await conn.execute(_DAY_PICKS, (group_id, game_ids))
            return [PickRow(*row) for row in await cursor.fetchall()]

    async def ranking(self, group_id: int) -> list[RankRow]:
        async with await self._open() as conn:
            cursor = await conn.execute(_RANKING, (group_id,))
            return [RankRow(*row) for row in await cursor.fetchall()]

    async def pending_games(self, before: datetime, limit: int, group_id: int | None) -> list[GameRow]:
        async with await self._open() as conn:
            cursor = await conn.execute(_PENDING, (before, group_id, group_id, limit))
            return [_game(row) for row in await cursor.fetchall()]

    async def settle_game(self, game_id: str, status: str, winner: str | None, settled_at: datetime) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """update garrafao.games set status = %s, winner = %s, settled_at = %s
                where game_id = %s and settled_at is null""",
                (status, winner, settled_at, game_id),
            )
