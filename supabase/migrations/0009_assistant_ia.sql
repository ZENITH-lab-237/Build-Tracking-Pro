-- =====================================================================
-- 0009 — Assistant IA : comptage des appels et budget mensuel fixe (version 0.13)
--
-- Chaque question posée à l'assistant est comptée (jetons et coût en dollars), SANS le texte de la
-- question ni de la réponse. La fonction serveur « assistant-ia » refuse d'appeler l'IA quand le
-- budget du mois ou le quota du jour de la personne est atteint.
-- Lecture et écriture : fonction serveur seulement (clé secrète). Aucun accès depuis les téléphones.
-- =====================================================================

create table if not exists public.ia_usage (
  id bigint generated always as identity primary key,
  cree_le timestamptz not null default now(),
  entreprise_code text not null,
  user_id uuid not null,
  mode text not null,
  modele text not null,
  entree int not null default 0,
  sortie int not null default 0,
  cache_lu int not null default 0,
  cache_ecrit int not null default 0,
  cout_usd numeric(10, 5) not null default 0,
  fin text
);
create index if not exists ia_usage_date_idx on public.ia_usage (cree_le);
create index if not exists ia_usage_user_idx on public.ia_usage (user_id, cree_le);
-- RLS activée SANS aucune règle : personne ne lit ni n'écrit, sauf la clé secrète du serveur
alter table public.ia_usage enable row level security;
revoke all on public.ia_usage from anon, authenticated;

-- Coût du mois en cours (toutes entreprises) et nombre de questions de la personne aujourd'hui
-- (jour de Douala, UTC+1)
create or replace function public.ia_budget_etat(p_user uuid)
returns table(cout_mois numeric, questions_jour int) language sql stable security definer set search_path = '' as $$
  select
    coalesce((select sum(u.cout_usd) from public.ia_usage u where u.cree_le >= date_trunc('month', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'), 0),
    (select count(*)::int from public.ia_usage u where u.user_id = p_user
       and u.cree_le >= date_trunc('day', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala');
$$;
revoke execute on function public.ia_budget_etat(uuid) from public, anon, authenticated;
grant execute on function public.ia_budget_etat(uuid) to service_role;

-- Suivi pour les concepteurs (console SQL) : dépense par mois et par entreprise
--   select date_trunc('month', cree_le) mois, entreprise_code, count(*) questions, sum(cout_usd) dollars
--   from public.ia_usage group by 1, 2 order by 1 desc, 2;
