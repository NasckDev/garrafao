-- Palpites em grupo: só apelido e palpites (sem e-mail, sem senha). O token do membro é guardado como sha256.
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/store.py).
create table if not exists garrafao.groups (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists garrafao.members (
  id bigint generated always as identity primary key,
  group_id bigint not null references garrafao.groups (id) on delete cascade,
  nickname text not null,
  token_hash bytea not null,
  created_at timestamptz not null default now()
);

create unique index if not exists members_group_nickname on garrafao.members (group_id, lower(nickname));

create table if not exists garrafao.games (
  game_id text primary key,
  day text not null,
  start_at timestamptz not null,
  home jsonb not null,
  away jsonb not null,
  status text not null,
  winner text check (winner in ('home', 'away')),
  settled_at timestamptz
);

create table if not exists garrafao.picks (
  member_id bigint not null references garrafao.members (id) on delete cascade,
  game_id text not null references garrafao.games (game_id),
  side text not null check (side in ('home', 'away')),
  made_at timestamptz not null default now(),
  primary key (member_id, game_id)
);

create index if not exists picks_game on garrafao.picks (game_id);
