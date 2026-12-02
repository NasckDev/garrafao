-- Contas leves: apelido de basquete com tag (Nick#0042), sessão por cookie (só o sha256 do token fica aqui),
-- passkeys, código de recuperação (hash com sal) e vínculo opcional com o Google (só o `sub`, sem e-mail).
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/pg.py).
create table if not exists garrafao.users (
  id uuid primary key,
  nickname text not null,
  tag integer not null check (tag between 0 and 9999),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  google_sub text unique,
  recovery_lookup text unique,
  recovery_salt bytea,
  recovery_hash bytea
);

create unique index if not exists users_nickname_tag on garrafao.users (lower(nickname), tag);

create table if not exists garrafao.sessions (
  token_hash bytea primary key,
  user_id uuid not null references garrafao.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent_hint text
);

create index if not exists sessions_user on garrafao.sessions (user_id);

create table if not exists garrafao.passkeys (
  credential_id bytea primary key,
  user_id uuid not null references garrafao.users (id) on delete cascade,
  public_key bytea not null,
  sign_count bigint not null default 0,
  rp_id text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists passkeys_user on garrafao.passkeys (user_id);

create table if not exists garrafao.auth_flows (
  handle_hash bytea primary key,
  kind text not null check (kind in ('passkey-register', 'passkey-login', 'google')),
  user_id uuid references garrafao.users (id) on delete cascade,
  payload jsonb not null,
  expires_at timestamptz not null
);

alter table garrafao.members add column if not exists user_id uuid references garrafao.users (id) on delete set null;

create index if not exists members_user on garrafao.members (user_id);
