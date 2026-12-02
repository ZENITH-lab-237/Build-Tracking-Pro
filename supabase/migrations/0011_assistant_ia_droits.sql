-- =====================================================================
-- 0011 — Assistant IA : mêmes règles d'accès que le reste du serveur (version 0.14)
--
-- La fonction « assistant-ia » demande au serveur, AVEC LA SESSION DE LA PERSONNE, qui elle est :
-- rien n'est renvoyé si le compte ou l'entreprise est désactivé, ou si la double authentification
-- (obligatoire ou activée par la personne) n'a pas été faite dans cette session — exactement comme
-- pour les chantiers, la messagerie et les documents (private.aal_suffisant).
-- =====================================================================
create or replace function public.ia_mon_acces()
returns table(entreprise_code text, role text, nb_chantiers int, sigle text, type text)
language sql stable security definer set search_path = '' as $$
  select p.entreprise_code, p.role, coalesce(cardinality(p.chantiers), 0), e.sigle, e.type
  from public.profils p join public.entreprises e on e.code = p.entreprise_code
  where p.user_id = (select auth.uid()) and p.actif and e.actif and private.aal_suffisant()
$$;
revoke execute on function public.ia_mon_acces() from public, anon;
grant execute on function public.ia_mon_acces() to authenticated;
