-- Inscrições de Web Push por dispositivo e times escolhidos; `last_notified_day` evita repetir o aviso do dia.
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/store.py).
create table if not exists garrafao.push_subs (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  teams text[] not null,
  device uuid not null,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_notified_day text
);
