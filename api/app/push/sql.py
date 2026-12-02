"""Acesso ao Postgres das inscrições de Web Push. Todo SQL é parametrizado."""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.pg import PgBase


@dataclass(frozen=True)
class PushSub:
    endpoint: str
    p256dh: str
    auth: str
    teams: list[str]


class PushStore(Protocol):
    async def save_subscription(self, endpoint: str, p256dh: str, auth: str, teams: list[str], device: str) -> None: ...

    async def delete_subscription(self, endpoint: str) -> None: ...

    async def subscriptions_to_notify(self, day: str, teams: list[str], limit: int) -> list[PushSub]: ...

    async def mark_notified(self, endpoint: str, day: str, at: datetime) -> None: ...


class PushSql(PgBase):
    """Métodos de push do PostgresStore."""

    async def save_subscription(self, endpoint: str, p256dh: str, auth: str, teams: list[str], device: str) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """insert into garrafao.push_subs (endpoint, p256dh, auth, teams, device) values (%s, %s, %s, %s, %s)
                on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
                  teams = excluded.teams, device = excluded.device""",
                (endpoint, p256dh, auth, teams, device),
            )

    async def delete_subscription(self, endpoint: str) -> None:
        async with await self._open() as conn:
            await conn.execute("delete from garrafao.push_subs where endpoint = %s", (endpoint,))

    async def subscriptions_to_notify(self, day: str, teams: list[str], limit: int) -> list[PushSub]:
        async with await self._open() as conn:
            cursor = await conn.execute(
                """select endpoint, p256dh, auth, teams from garrafao.push_subs
                where last_notified_day is distinct from %s and teams && %s::text[]
                order by created_at limit %s""",
                (day, teams, limit),
            )
            return [PushSub(row[0], row[1], row[2], list(row[3])) for row in await cursor.fetchall()]

    async def mark_notified(self, endpoint: str, day: str, at: datetime) -> None:
        async with await self._open() as conn:
            await conn.execute(
                "update garrafao.push_subs set last_notified_day = %s, last_ok_at = %s where endpoint = %s",
                (day, at, endpoint),
            )
