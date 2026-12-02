"""Postgres do "Quem é o cara?": partida do dia por conta (transacional) e rankings. SQL sempre parametrizado."""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Protocol
from uuid import UUID

from app.pg import PgBase


class ChallengeOver(Exception):
    pass


class AlreadyGuessed(Exception):
    pass


@dataclass(frozen=True)
class Attempt:
    player_ids: list[str]
    hints: int
    started_at: datetime
    solved: bool | None = None
    ms: int | None = None


@dataclass(frozen=True)
class DayEntry:
    rank: int
    user_id: UUID
    nickname: str
    tag: int
    guesses: int
    ms: int


@dataclass(frozen=True)
class SeasonEntry:
    rank: int
    user_id: UUID
    nickname: str
    tag: int
    points: int
    solved: int
    streak: int
    best: int


class ChallengeStore(Protocol):
    async def challenge_attempt(self, user_id: UUID, day: str, start_at: datetime | None) -> Attempt | None: ...

    async def challenge_guess(
        self, user_id: UUID, day: str, player_id: str, answer_id: str, max_guesses: int, now: datetime
    ) -> Attempt: ...

    async def challenge_hint(self, user_id: UUID, day: str, max_hints: int, now: datetime) -> Attempt: ...

    async def day_leaderboard(self, day: str, limit: int) -> list[DayEntry]: ...

    async def day_position(self, day: str, user_id: UUID) -> DayEntry | None: ...

    async def season_leaderboard(self, first: date, last: date, today: date, limit: int) -> list[SeasonEntry]: ...

    async def season_position(self, first: date, last: date, today: date, user_id: UUID) -> SeasonEntry | None: ...


_ATTEMPT = """select a.player_ids, a.hints, a.started_at, r.solved, r.ms
from garrafao.challenge_attempts a
left join garrafao.challenge_results r on r.user_id = a.user_id and r.day = a.day
where a.user_id = %s and a.day = %s"""

_DAY_RANKED = """with ranked as (
  select r.user_id, u.nickname, u.tag, r.guesses, r.ms,
    rank() over (order by r.guesses, r.ms) as position
  from garrafao.challenge_results r join garrafao.users u on u.id = r.user_id
  where r.day = %s and r.solved
)
select position, user_id, nickname, tag, guesses, ms from ranked"""

_SEASON_RANKED = """with solved as (
  select user_id, day::date as d, guesses from garrafao.challenge_results
  where solved and day::date between %s and %s
),
runs as (
  select user_id, count(*) as len, max(d) as last
  from (select user_id, d, d - (row_number() over (partition by user_id order by d))::int as grp from solved) g
  group by user_id, grp
),
totals as (
  select s.user_id, sum(9 - s.guesses) as points, count(*) as solved,
    coalesce((select max(len) from runs where runs.user_id = s.user_id and runs.last >= %s::date - 1), 0) as streak,
    (select max(len) from runs where runs.user_id = s.user_id) as best
  from solved s group by s.user_id
),
ranked as (
  select t.*, u.nickname, u.tag, rank() over (order by t.points desc, t.solved desc) as position
  from totals t join garrafao.users u on u.id = t.user_id
)
select position, user_id, nickname, tag, points, solved, streak, best from ranked"""


def _attempt(row: tuple[Any, ...]) -> Attempt:
    return Attempt(list(row[0]), int(row[1]), row[2], row[3], row[4])


def _season(row: tuple[Any, ...]) -> SeasonEntry:
    return SeasonEntry(int(row[0]), row[1], row[2], int(row[3]), int(row[4]), int(row[5]), int(row[6]), int(row[7]))


class ChallengeSql(PgBase):
    """Métodos do desafio do PostgresStore."""

    async def challenge_attempt(self, user_id: UUID, day: str, start_at: datetime | None) -> Attempt | None:
        """Partida do dia; com `start_at`, começa a contar o tempo se ainda não começou."""
        async with await self._open() as conn:
            if start_at is not None:
                await conn.execute(
                    """insert into garrafao.challenge_attempts (user_id, day, started_at) values (%s, %s, %s)
                    on conflict (user_id, day) do nothing""",
                    (user_id, day, start_at),
                )
            cursor = await conn.execute(_ATTEMPT, (user_id, day))
            row = await cursor.fetchone()
        return None if row is None else _attempt(row)

    async def challenge_guess(
        self, user_id: UUID, day: str, player_id: str, answer_id: str, max_guesses: int, now: datetime
    ) -> Attempt:
        """Registra o palpite com a linha travada: dois palpites simultâneos não passam do limite nem duplicam."""
        async with await self._open() as conn, conn.transaction():
            await conn.execute(
                """insert into garrafao.challenge_attempts (user_id, day, started_at) values (%s, %s, %s)
                on conflict (user_id, day) do nothing""",
                (user_id, day, now),
            )
            cursor = await conn.execute(
                """select player_ids, hints, started_at from garrafao.challenge_attempts
                where user_id = %s and day = %s for update""",
                (user_id, day),
            )
            ids, hints, started_at = await cursor.fetchone()  # type: ignore[misc]
            cursor = await conn.execute(
                "select 1 from garrafao.challenge_results where user_id = %s and day = %s", (user_id, day)
            )
            if await cursor.fetchone() is not None or len(ids) >= max_guesses:
                raise ChallengeOver()
            if player_id in ids:
                raise AlreadyGuessed()
            ids = [*ids, player_id]
            await conn.execute(
                "update garrafao.challenge_attempts set player_ids = %s where user_id = %s and day = %s",
                (ids, user_id, day),
            )
            solved = player_id == answer_id
            if not solved and len(ids) < max_guesses:
                return Attempt(ids, hints, started_at)
            ms = max(0, int((now - started_at).total_seconds() * 1000))
            await conn.execute(
                """insert into garrafao.challenge_results (user_id, day, guesses, solved, ms, hints)
                values (%s, %s, %s, %s, %s, %s)""",
                (user_id, day, len(ids), solved, ms, hints),
            )
            return Attempt(ids, hints, started_at, solved, ms)

    async def challenge_hint(self, user_id: UUID, day: str, max_hints: int, now: datetime) -> Attempt:
        async with await self._open() as conn, conn.transaction():
            await conn.execute(
                """insert into garrafao.challenge_attempts (user_id, day, started_at) values (%s, %s, %s)
                on conflict (user_id, day) do nothing""",
                (user_id, day, now),
            )
            cursor = await conn.execute(
                "select 1 from garrafao.challenge_results where user_id = %s and day = %s", (user_id, day)
            )
            if await cursor.fetchone() is not None:
                raise ChallengeOver()
            await conn.execute(
                """update garrafao.challenge_attempts set hints = least(hints + 1, %s)
                where user_id = %s and day = %s""",
                (max_hints, user_id, day),
            )
            cursor = await conn.execute(_ATTEMPT, (user_id, day))
            return _attempt(await cursor.fetchone())  # type: ignore[arg-type]

    async def day_leaderboard(self, day: str, limit: int) -> list[DayEntry]:
        async with await self._open() as conn:
            cursor = await conn.execute(f"{_DAY_RANKED} order by position, nickname limit %s", (day, limit))
            return [DayEntry(int(r[0]), r[1], r[2], int(r[3]), int(r[4]), int(r[5])) for r in await cursor.fetchall()]

    async def day_position(self, day: str, user_id: UUID) -> DayEntry | None:
        async with await self._open() as conn:
            cursor = await conn.execute(f"{_DAY_RANKED} where user_id = %s", (day, user_id))
            r = await cursor.fetchone()
        return None if r is None else DayEntry(int(r[0]), r[1], r[2], int(r[3]), int(r[4]), int(r[5]))

    async def season_leaderboard(self, first: date, last: date, today: date, limit: int) -> list[SeasonEntry]:
        async with await self._open() as conn:
            cursor = await conn.execute(
                f"{_SEASON_RANKED} order by position, nickname limit %s", (first, last, today, limit)
            )
            return [_season(row) for row in await cursor.fetchall()]

    async def season_position(self, first: date, last: date, today: date, user_id: UUID) -> SeasonEntry | None:
        async with await self._open() as conn:
            cursor = await conn.execute(f"{_SEASON_RANKED} where user_id = %s", (first, last, today, user_id))
            row = await cursor.fetchone()
        return None if row is None else _season(row)
