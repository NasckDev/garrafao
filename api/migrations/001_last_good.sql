-- Último dado bom de cada operação da API. Referência: em produção a própria API garante este esquema
-- na primeira gravação de cada processo (app/store.py, SCHEMA_STATEMENTS), porque o build da Vercel não migra.
create schema if not exists garrafao;

create table if not exists garrafao.last_good (
  op text not null,
  params text not null,
  body jsonb not null,
  saved_at timestamptz not null,
  primary key (op, params)
);
