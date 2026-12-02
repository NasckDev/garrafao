-- Votos da enquete "Quem leva?": um por dispositivo e jogo; votar de novo troca o lado. Referência: em produção a
-- própria API garante este esquema no primeiro uso de cada processo (app/store.py, SCHEMA_STATEMENTS).
create table if not exists garrafao.poll_votes (
  game_id text not null,
  device text not null,
  side text not null check (side in ('home', 'away')),
  voted_at timestamptz not null default now(),
  primary key (game_id, device)
);
