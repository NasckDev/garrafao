-- Estado do aparelho salvo na conta (times, jogadores, tema, votos, sequência, atividade e avisos), um por conta.
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/pg.py).
create table if not exists garrafao.user_state (
  user_id uuid primary key references garrafao.users (id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null
);
