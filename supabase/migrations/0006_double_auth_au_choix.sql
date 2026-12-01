-- =====================================================================
-- Build Tracking Pro — migration 0006 (version 0.8) : double authentification AU CHOIX
--
-- Chaque employé peut activer la double authentification dans « Mon compte » (décision du client :
-- pas d'obligation pour la direction). Elle reste OBLIGATOIRE pour les comptes techniques
-- (concepteurs, maintenance « developpeur »).
-- Quand elle est activée, c'est le SERVEUR qui l'exige : sans le code à 6 chiffres (jeton « aal2 »),
-- le compte ne voit plus aucune donnée de l'entreprise (seulement son propre profil, pour que
-- l'application sache qu'il faut demander le code).
-- =====================================================================

/** Vrai si la session a le niveau d'authentification exigé pour ce compte */
create or replace function private.aal_suffisant()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
      or (not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified')
          and not exists (select 1 from public.profils p where p.user_id = (select auth.uid()) and p.role in ('concepteur', 'developpeur')))
$$;

-- L'entreprise de la personne connectée : inconnue tant que le code n'a pas été saisi (si exigé).
-- Toutes les règles d'accès qui s'appuient sur cette fonction en profitent automatiquement.
create or replace function private.mon_entreprise()
returns text language sql stable security definer set search_path = '' as $$
  select p.entreprise_code from public.profils p join public.entreprises e on e.code = p.entreprise_code
  where p.user_id = (select auth.uid()) and p.actif and e.actif and private.aal_suffisant()
$$;

create or replace function private.participe(conv_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.aal_suffisant()
     and exists (select 1 from public.conversations where id = conv_id and (select auth.uid()) = any (participants))
$$;

create or replace function public.mes_conversations()
returns table(id text, entreprise_code text, type text, nom text, sous_titre text, chantier_id text, participants uuid[],
              ouverte_par uuid, dernier_texte text, dernieres_pieces jsonb, dernier_auteur uuid, dernier_le timestamptz, non_lus bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.entreprise_code, c.type, c.nom, c.sous_titre, c.chantier_id, c.participants, c.ouverte_par,
         d.texte, d.pieces, d.auteur_id, d.envoye_le,
         (select count(*) from public.messages m
           where m.conversation_id = c.id and m.auteur_id <> (select auth.uid())
             and not exists (select 1 from public.lectures l where l.message_id = m.id and l.user_id = (select auth.uid())))
  from public.conversations c
  left join lateral (select m.texte, m.pieces, m.auteur_id, m.envoye_le from public.messages m
                     where m.conversation_id = c.id order by m.envoye_le desc limit 1) d on true
  where (select auth.uid()) = any (c.participants) and private.aal_suffisant()
  order by d.envoye_le desc nulls last, c.nom
$$;

-- Son propre profil reste lisible (l'application en a besoin pour savoir qu'il faut demander le code)
create policy "profils : son propre profil" on public.profils
  for select to authenticated using (user_id = (select auth.uid()));
