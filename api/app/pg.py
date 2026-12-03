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
    """create table if not exists garrafao.users (
  id uuid primary key,
  nickname text not null,
  tag integer not null check (tag between 0 and 9999),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  google_sub text unique,
  recovery_lookup text unique,
  recovery_salt bytea,
  recovery_hash bytea
)""",
    "create unique index if not exists users_nickname_tag on garrafao.users (lower(nickname), tag)",
    """create table if not exists garrafao.sessions (
  token_hash bytea primary key,
  user_id uuid not null references garrafao.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent_hint text
)""",
    "create index if not exists sessions_user on garrafao.sessions (user_id)",
    """create table if not exists garrafao.passkeys (
  credential_id bytea primary key,
  user_id uuid not null references garrafao.users (id) on delete cascade,
  public_key bytea not null,
  sign_count bigint not null default 0,
  rp_id text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
)""",
    "create index if not exists passkeys_user on garrafao.passkeys (user_id)",
    """create table if not exists garrafao.auth_flows (
  handle_hash bytea primary key,
  kind text not null check (kind in ('passkey-register', 'passkey-login', 'google')),
  user_id uuid references garrafao.users (id) on delete cascade,
  payload jsonb not null,
  expires_at timestamptz not null
)""",
    (
        "alter table garrafao.members add column if not exists user_id uuid references garrafao.users (id) on"
        " delete set null"
    ),
    "create index if not exists members_user on garrafao.members (user_id)",
    """create table if not exists garrafao.challenge_attempts (
  user_id uuid not null references garrafao.users (id) on delete cascade,
  day text not null,
  player_ids text[] not null default '{}',
  hints integer not null default 0,
  started_at timestamptz not null,
  primary key (user_id, day)
)""",
    """create table if not exists garrafao.challenge_results (
  user_id uuid not null references garrafao.users (id) on delete cascade,
  day text not null,
  guesses integer not null,
  solved boolean not null,
  ms integer not null,
  hints integer not null default 0,
  primary key (user_id, day)
)""",
    "create index if not exists challenge_results_day on garrafao.challenge_results (day)",
    "alter table garrafao.users add column if not exists google_name text",
    "alter table garrafao.users add column if not exists google_picture text",
    "alter table garrafao.sessions add column if not exists method text",
    """create or replace view garrafao.accounts_overview as
select
  u.id,
  u.nickname,
  u.tag,
  u.nickname || '#' || lpad(u.tag::text, 4, '0') as display,
  u.created_at,
  u.last_seen_at,
  u.google_sub is not null as has_google,
  coalesce(pk.passkeys, 0) as passkeys,
  u.recovery_hash is not null as has_recovery_code,
  case
    when u.google_sub is not null then 'google'
    when coalesce(pk.passkeys, 0) > 0 then 'passkey'
    when u.recovery_hash is not null then 'recovery'
    else 'anonymous'
  end as account_kind,
  u.google_name,
  u.google_picture,
  last_session.user_agent_hint as last_device,
  last_session.method as last_login_method,
  last_session.created_at as last_login_at,
  coalesce(ch.played, 0) as challenges_played,
  coalesce(ch.solved, 0) as challenges_solved,
  coalesce(gr.groups, 0) as groups
from garrafao.users u
left join lateral (
  select count(*) as passkeys from garrafao.passkeys p where p.user_id = u.id
) pk on true
left join lateral (
  select s.user_agent_hint, s.method, s.created_at from garrafao.sessions s
  where s.user_id = u.id order by s.created_at desc limit 1
) last_session on true
left join lateral (
  select count(*) as played, count(*) filter (where r.solved) as solved
  from garrafao.challenge_results r where r.user_id = u.id
) ch on true
left join lateral (
  select count(*) as groups from garrafao.members m where m.user_id = u.id
) gr on true""",
    """create table if not exists garrafao.user_state (
  user_id uuid primary key references garrafao.users (id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null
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
