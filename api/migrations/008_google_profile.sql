-- Nome e foto do Google (só da própria pessoa, atualizados a cada entrada com Google), como cada sessão foi aberta
-- e a visão de leitura usada pelo painel de visitas. Referência: a API garante este esquema no primeiro uso (app/pg.py).
alter table garrafao.users add column if not exists google_name text;

alter table garrafao.users add column if not exists google_picture text;

alter table garrafao.sessions add column if not exists method text;

create or replace view garrafao.accounts_overview as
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
) gr on true;
