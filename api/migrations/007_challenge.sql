-- "Quem é o cara?" no servidor: tentativa em andamento e resultado do dia por conta (uma partida por dia).
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/pg.py).
create table if not exists garrafao.challenge_attempts (
  user_id uuid not null references garrafao.users (id) on delete cascade,
  day text not null,
  player_ids text[] not null default '{}',
  hints integer not null default 0,
  started_at timestamptz not null,
  primary key (user_id, day)
);

create table if not exists garrafao.challenge_results (
  user_id uuid not null references garrafao.users (id) on delete cascade,
  day text not null,
  guesses integer not null,
  solved boolean not null,
  ms integer not null,
  hints integer not null default 0,
  primary key (user_id, day)
);

create index if not exists challenge_results_day on garrafao.challenge_results (day);
