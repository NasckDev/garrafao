"""Conexão curta ao Postgres e o esquema `garrafao`, garantido uma vez por processo no primeiro uso."""

import asyncio
from typing import Any

import psycopg

CONNECT_TIMEOUT_S = 3

SCHEMA_STATEMENTS = (
    "create schema if not exists garrafao",
    """create table if not exists garrafao.last_good (
  op text not null,
  params text not null,
  body jsonb not null,
  saved_at timestamptz not null,
  primary key (op, params)
)""",
    """create table if not exists garrafao.poll_votes (
  game_id text not null,
  device text not null,
  side text not null check (side in ('home', 'away')),
  voted_at timestamptz not null default now(),
  primary key (game_id, device)
)""",
    """create table if not exists garrafao.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (bucket, window_start)
)""",
    """create table if not exists garrafao.groups (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now()
)""",
    """create table if not exists garrafao.members (
  id bigint generated always as identity primary key,
  group_id bigint not null references garrafao.groups (id) on delete cascade,
  nickname text not null,
  token_hash bytea not null,
  created_at timestamptz not null default now()
)""",
    "create unique index if not exists members_group_nickname on garrafao.members (group_id, lower(nickname))",
    """create table if not exists garrafao.games (
  game_id text primary key,
  day text not null,
  start_at timestamptz not null,
  home jsonb not null,
  away jsonb not null,
  status text not null,
  winner text check (winner in ('home', 'away')),
  settled_at timestamptz
)""",
    """create table if not exists garrafao.picks (
  member_id bigint not null references garrafao.members (id) on delete cascade,
  game_id text not null references garrafao.games (game_id),
  side text not null check (side in ('home', 'away')),
  made_at timestamptz not null default now(),
  primary key (member_id, game_id)
)""",
    "create index if not exists picks_game on garrafao.picks (game_id)",
    """create table if not exists garrafao.push_subs (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  teams text[] not null,
  device uuid not null,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_notified_day text
)""",
)


class PgBase:
    def __init__(self, url: str) -> None:
        self._url = url
        self._schema_ready = False
        self._schema_lock = asyncio.Lock()

    async def _connect(self) -> psycopg.AsyncConnection[Any]:
        return await psycopg.AsyncConnection.connect(
            self._url, autocommit=True, connect_timeout=CONNECT_TIMEOUT_S, prepare_threshold=None
        )

    async def _ensure_schema(self, conn: psycopg.AsyncConnection[Any]) -> None:
        if self._schema_ready:
            return
        async with self._schema_lock:
            if self._schema_ready:
                return
            for statement in SCHEMA_STATEMENTS:
                await conn.execute(statement)
            self._schema_ready = True

    async def _open(self) -> psycopg.AsyncConnection[Any]:
        conn = await self._connect()
        try:
            await self._ensure_schema(conn)
        except BaseException:
            await conn.close()
            raise
        return conn
