-- =====================================================================
-- 0010 — Assistant IA GRATUIT (Cloudflare Workers AI) : comptage des « neurones » (version 0.13.1)
--
-- L'offre gratuite de Cloudflare donne 10 000 neurones par jour (remis à zéro à minuit UTC).
-- La fonction « assistant-ia » s'arrête avant ce quota (et Cloudflare refuse au-delà, sans facturer).
-- =====================================================================
alter table public.ia_usage add column if not exists neurones int not null default 0;

drop function if exists public.ia_budget_etat(uuid);
create function public.ia_budget_etat(p_user uuid)
returns table(cout_mois numeric, questions_jour int, neurones_jour int) language sql stable security definer set search_path = '' as $$
  select
    coalesce((select sum(u.cout_usd) from public.ia_usage u where u.cree_le >= date_trunc('month', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'), 0),
    (select count(*)::int from public.ia_usage u where u.user_id = p_user
       and u.cree_le >= date_trunc('day', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'),
    -- Quota Cloudflare : journée UTC (de 1 h à 1 h, heure de Douala)
    coalesce((select sum(u.neurones)::int from public.ia_usage u where u.cree_le >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'), 0);
$$;
revoke execute on function public.ia_budget_etat(uuid) from public, anon, authenticated;
grant execute on function public.ia_budget_etat(uuid) to service_role;
