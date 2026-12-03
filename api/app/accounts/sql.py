"""Acesso ao Postgres das contas. Todo SQL é parametrizado; as regras ficam em app/accounts/*."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from app.pg import PgBase

PRUNE_INTERVAL = timedelta(minutes=10)


@dataclass(frozen=True)
class User:
    id: UUID
    nickname: str
    tag: int
    google: bool = False
    passkeys: int = 0
    recovery: bool = False
    google_name: str | None = None
    google_picture: str | None = None


@dataclass(frozen=True)
class StoredPasskey:
    user_id: UUID
    public_key: bytes
    sign_count: int
    rp_id: str


class AccountStore(Protocol):
    async def create_user(self, user_id: UUID, nickname: str, tags: Iterable[int]) -> User | None: ...

    async def user_by_id(self, user_id: UUID) -> User | None: ...

    async def rename_user(self, user_id: UUID, nickname: str, tags: Iterable[int]) -> User | None: ...

    async def nickname_usage(self, nicknames: list[str]) -> dict[str, int]: ...

    async def create_session(
        self, token_hash: bytes, user_id: UUID, now: datetime, expires_at: datetime, hint: str, method: str
    ) -> None: ...

    async def session_user(self, token_hash: bytes, now: datetime) -> User | None: ...

    async def delete_session(self, token_hash: bytes) -> None: ...

    async def save_flow(
        self, handle_hash: bytes, kind: str, user_id: UUID | None, payload: dict[str, Any], expires_at: datetime
    ) -> None: ...

    async def take_flow(
        self, handle_hash: bytes, kind: str, now: datetime
    ) -> tuple[UUID | None, dict[str, Any]] | None: ...

    async def passkey_ids(self, user_id: UUID) -> list[bytes]: ...

    async def add_passkey(
        self, credential_id: bytes, user_id: UUID, public_key: bytes, sign_count: int, rp_id: str
    ) -> bool: ...

    async def passkey(self, credential_id: bytes) -> StoredPasskey | None: ...

    async def touch_passkey(self, credential_id: bytes, sign_count: int, now: datetime) -> None: ...

    async def set_recovery(self, user_id: UUID, lookup: str, salt: bytes, digest: bytes) -> bool: ...

    async def recovery(self, lookup: str) -> tuple[UUID, bytes, bytes] | None: ...

    async def clear_recovery(self, user_id: UUID) -> None: ...

    async def user_by_google(self, sub: str) -> UUID | None: ...

    async def link_google(self, user_id: UUID, sub: str) -> bool: ...

    async def set_google_profile(self, user_id: UUID, name: str | None, picture: str | None) -> None: ...

    async def user_groups(self, user_id: UUID) -> list[tuple[str, str, int, str]]: ...

    async def link_member(self, member_id: int, user_id: UUID) -> bool: ...

    async def account_stats(self, user_id: UUID) -> dict[str, int]: ...

    async def user_state(self, user_id: UUID) -> tuple[dict[str, Any], datetime] | None: ...

    async def save_user_state(self, user_id: UUID, state: dict[str, Any], now: datetime) -> datetime: ...


_USER = """select u.id, u.nickname, u.tag, u.google_sub is not null,
  (select count(*) from garrafao.passkeys p where p.user_id = u.id), u.recovery_hash is not null,
  u.google_name, u.google_picture
from garrafao.users u"""


def _user(row: tuple[Any, ...]) -> User:
    return User(row[0], row[1], row[2], bool(row[3]), int(row[4]), bool(row[5]), row[6], row[7])


class AccountSql(PgBase):
    """Métodos de contas do PostgresStore."""

    _account_pruned_at: datetime | None = None

    async def create_user(self, user_id: UUID, nickname: str, tags: Iterable[int]) -> User | None:
        async with await self._open() as conn:
            for tag in tags:
                try:
                    await conn.execute(
                        "insert into garrafao.users (id, nickname, tag) values (%s, %s, %s)", (user_id, nickname, tag)
                    )
                except psycopg.errors.UniqueViolation:
                    continue
                return User(user_id, nickname, tag)
        return None

    async def user_by_id(self, user_id: UUID) -> User | None:
        async with await self._open() as conn:
            cursor = await conn.execute(f"{_USER} where u.id = %s", (user_id,))
            row = await cursor.fetchone()
        return None if row is None else _user(row)

    async def rename_user(self, user_id: UUID, nickname: str, tags: Iterable[int]) -> User | None:
        async with await self._open() as conn:
            for tag in tags:
                try:
                    await conn.execute(
                        "update garrafao.users set nickname = %s, tag = %s where id = %s", (nickname, tag, user_id)
                    )
                except psycopg.errors.UniqueViolation:
                    continue
                cursor = await conn.execute(f"{_USER} where u.id = %s", (user_id,))
                row = await cursor.fetchone()
                return None if row is None else _user(row)
        return None

    async def nickname_usage(self, nicknames: list[str]) -> dict[str, int]:
        async with await self._open() as conn:
            cursor = await conn.execute(
                "select lower(nickname), count(*) from garrafao.users where lower(nickname) = any(%s) group by 1",
                ([n.lower() for n in nicknames],),
            )
            return {row[0]: int(row[1]) for row in await cursor.fetchall()}

    async def create_session(
        self, token_hash: bytes, user_id: UUID, now: datetime, expires_at: datetime, hint: str, method: str
    ) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """insert into garrafao.sessions (token_hash, user_id, created_at, expires_at, user_agent_hint, method)
                values (%s, %s, %s, %s, %s, %s)""",
                (token_hash, user_id, now, expires_at, hint, method),
            )
            if self._account_pruned_at is None or now - self._account_pruned_at >= PRUNE_INTERVAL:
                self._account_pruned_at = now
                await conn.execute("delete from garrafao.sessions where expires_at < %s", (now,))
                await conn.execute("delete from garrafao.auth_flows where expires_at < %s", (now,))

    async def session_user(self, token_hash: bytes, now: datetime) -> User | None:
        async with await self._open() as conn:
            cursor = await conn.execute(
                f"""{_USER} join garrafao.sessions s on s.user_id = u.id
                where s.token_hash = %s and s.expires_at > %s""",
                (token_hash, now),
            )
            row = await cursor.fetchone()
            if row is not None:
                await conn.execute(
                    "update garrafao.users set last_seen_at = %s where id = %s and last_seen_at < %s",
                    (now, row[0], now - timedelta(hours=1)),
                )
        return None if row is None else _user(row)

    async def delete_session(self, token_hash: bytes) -> None:
        async with await self._open() as conn:
            await conn.execute("delete from garrafao.sessions where token_hash = %s", (token_hash,))

    async def save_flow(
        self, handle_hash: bytes, kind: str, user_id: UUID | None, payload: dict[str, Any], expires_at: datetime
    ) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """insert into garrafao.auth_flows (handle_hash, kind, user_id, payload, expires_at)
                values (%s, %s, %s, %s, %s)""",
                (handle_hash, kind, user_id, Jsonb(payload), expires_at),
            )

    async def take_flow(
        self, handle_hash: bytes, kind: str, now: datetime
    ) -> tuple[UUID | None, dict[str, Any]] | None:
        """Lê e apaga o fluxo (uso único): um desafio de passkey ou um `state` do Google nunca vale duas vezes."""
        async with await self._open() as conn:
            cursor = await conn.execute(
                """delete from garrafao.auth_flows where handle_hash = %s and kind = %s
                returning user_id, payload, expires_at""",
                (handle_hash, kind),
            )
            row = await cursor.fetchone()
        if row is None or row[2] <= now:
            return None
        return row[0], row[1]

    async def passkey_ids(self, user_id: UUID) -> list[bytes]:
        async with await self._open() as conn:
            cursor = await conn.execute("select credential_id from garrafao.passkeys where user_id = %s", (user_id,))
            return [bytes(row[0]) for row in await cursor.fetchall()]

    async def add_passkey(
        self, credential_id: bytes, user_id: UUID, public_key: bytes, sign_count: int, rp_id: str
    ) -> bool:
        async with await self._open() as conn:
            try:
                await conn.execute(
                    """insert into garrafao.passkeys (credential_id, user_id, public_key, sign_count, rp_id)
                    values (%s, %s, %s, %s, %s)""",
                    (credential_id, user_id, public_key, sign_count, rp_id),
                )
            except psycopg.errors.UniqueViolation:
                return False
        return True

    async def passkey(self, credential_id: bytes) -> StoredPasskey | None:
        async with await self._open() as conn:
            cursor = await conn.execute(
                "select user_id, public_key, sign_count, rp_id from garrafao.passkeys where credential_id = %s",
                (credential_id,),
            )
            row = await cursor.fetchone()
        return None if row is None else StoredPasskey(row[0], bytes(row[1]), int(row[2]), row[3])

    async def touch_passkey(self, credential_id: bytes, sign_count: int, now: datetime) -> None:
        async with await self._open() as conn:
            await conn.execute(
                "update garrafao.passkeys set sign_count = %s, last_used_at = %s where credential_id = %s",
                (sign_count, now, credential_id),
            )

    async def set_recovery(self, user_id: UUID, lookup: str, salt: bytes, digest: bytes) -> bool:
        async with await self._open() as conn:
            try:
                await conn.execute(
                    """update garrafao.users set recovery_lookup = %s, recovery_salt = %s, recovery_hash = %s
                    where id = %s""",
                    (lookup, salt, digest, user_id),
                )
            except psycopg.errors.UniqueViolation:
                return False
        return True

    async def recovery(self, lookup: str) -> tuple[UUID, bytes, bytes] | None:
        async with await self._open() as conn:
            cursor = await conn.execute(
                "select id, recovery_salt, recovery_hash from garrafao.users where recovery_lookup = %s", (lookup,)
            )
            row = await cursor.fetchone()
        return None if row is None or row[1] is None else (row[0], bytes(row[1]), bytes(row[2]))

    async def clear_recovery(self, user_id: UUID) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """update garrafao.users set recovery_lookup = null, recovery_salt = null, recovery_hash = null
                where id = %s""",
                (user_id,),
            )

    async def user_by_google(self, sub: str) -> UUID | None:
        async with await self._open() as conn:
            cursor = await conn.execute("select id from garrafao.users where google_sub = %s", (sub,))
            row = await cursor.fetchone()
        return None if row is None else row[0]

    async def link_google(self, user_id: UUID, sub: str) -> bool:
        """Vincula só se a conta ainda não tem Google e o `sub` não está em outra conta."""
        async with await self._open() as conn:
            try:
                cursor = await conn.execute(
                    "update garrafao.users set google_sub = %s where id = %s and google_sub is null", (sub, user_id)
                )
            except psycopg.errors.UniqueViolation:
                return False
        return cursor.rowcount == 1

    async def set_google_profile(self, user_id: UUID, name: str | None, picture: str | None) -> None:
        async with await self._open() as conn:
            await conn.execute(
                """update garrafao.users set google_name = %s, google_picture = %s
                where id = %s and google_sub is not null""",
                (name, picture, user_id),
            )

    async def user_groups(self, user_id: UUID) -> list[tuple[str, str, int, str]]:
        async with await self._open() as conn:
            cursor = await conn.execute(
                """select g.code, g.name, m.id, m.nickname from garrafao.members m
                join garrafao.groups g on g.id = m.group_id where m.user_id = %s order by g.created_at, g.id""",
                (user_id,),
            )
            return [(row[0], row[1], int(row[2]), row[3]) for row in await cursor.fetchall()]

    async def link_member(self, member_id: int, user_id: UUID) -> bool:
        async with await self._open() as conn:
            cursor = await conn.execute(
                "update garrafao.members set user_id = %s where id = %s and (user_id is null or user_id = %s)",
                (user_id, member_id, user_id),
            )
        return cursor.rowcount == 1

    async def account_stats(self, user_id: UUID) -> dict[str, int]:
        async with await self._open() as conn:
            cursor = await conn.execute(
                """select
                  (select count(*) from garrafao.challenge_results where user_id = %s),
                  (select count(*) from garrafao.challenge_results where user_id = %s and solved),
                  (select count(*) from garrafao.members where user_id = %s)""",
                (user_id, user_id, user_id),
            )
            played, solved, groups = await cursor.fetchone()  # type: ignore[misc]
        return {"challengesPlayed": int(played), "challengesSolved": int(solved), "groups": int(groups)}

    async def user_state(self, user_id: UUID) -> tuple[dict[str, Any], datetime] | None:
        async with await self._open() as conn:
            cursor = await conn.execute(
                "select state, updated_at from garrafao.user_state where user_id = %s", (user_id,)
            )
            row = await cursor.fetchone()
        return None if row is None else (row[0], row[1])

    async def save_user_state(self, user_id: UUID, state: dict[str, Any], now: datetime) -> datetime:
        async with await self._open() as conn:
            cursor = await conn.execute(
                """insert into garrafao.user_state (user_id, state, updated_at) values (%s, %s, %s)
                on conflict (user_id) do update set state = excluded.state, updated_at = excluded.updated_at
                returning updated_at""",
                (user_id, Jsonb(state), now),
            )
            row = await cursor.fetchone()
        return row[0] if row else now
