-- Contadores de taxa dos POST (janela fixa por balde). O balde usa HMAC do IP ou o id do dispositivo, nunca o IP.
-- Referência: em produção a própria API garante este esquema no primeiro uso de cada processo (app/store.py).
create table if not exists garrafao.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null,
  primary key (bucket, window_start)
);
