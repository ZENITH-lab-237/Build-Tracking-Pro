-- =====================================================================
-- Build Tracking Pro — v0.6 : espace concepteurs, filiales, optimisations de la messagerie
-- (migrations appliquées : plateforme_concepteurs_et_filiales, messagerie_optimisations,
--  concepteurs_messagerie_support)
-- =====================================================================

-- Type d'entreprise ('client' ou 'plateforme' = concepteurs) et maison mère (filiales)
alter table public.entreprises add column type text not null default 'client' check (type in ('client', 'plateforme'));
alter table public.entreprises add column parent_code text references public.entreprises (code);
alter table public.entreprises add constraint pas_sa_propre_mere check (parent_code is null or parent_code <> code);

-- Une entreprise suspendue ne travaille plus
create or replace function private.mon_entreprise() returns text
language sql stable security definer set search_path = '' as $$
  select p.entreprise_code from public.profils p join public.entreprises e on e.code = p.entreprise_code
  where p.user_id = (select auth.uid()) and p.actif and e.actif
$$;

create function private.est_concepteur() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profils p join public.entreprises e on e.code = p.entreprise_code
                 where p.user_id = (select auth.uid()) and p.actif and p.role = 'concepteur' and e.type = 'plateforme')
$$;

-- Entreprises du même groupe (maison mère + filiales)
create function private.entreprises_du_groupe() returns setof text
language sql stable security definer set search_path = '' as $$
  with moi as (select e.code, coalesce(e.parent_code, e.code) as mere from public.entreprises e where e.code = private.mon_entreprise())
  select e.code from public.entreprises e, moi
  where e.type = 'client' and e.actif and (e.code = moi.mere or e.parent_code = moi.mere)
$$;
grant execute on all functions in schema private to authenticated;

drop policy "entreprise : lecture par ses membres" on public.entreprises;
create policy "entreprise : lecture par ses membres et son groupe" on public.entreprises
  for select to authenticated using (
    code = (select private.mon_entreprise()) or code in (select private.entreprises_du_groupe()) or (select private.est_concepteur()));
create policy "profils : direction du groupe" on public.profils
  for select to authenticated using (
    role in ('dg', 'daf', 'directeur_technique') and entreprise_code in (select private.entreprises_du_groupe()));

-- Concepteurs et maintenance : hors hiérarchie
create or replace function private.peut_ecrire_a(a uuid, b uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare pa public.profils; pb public.profils; na int; nb int;
begin
  select * into pa from public.profils where user_id = a and actif;
  select * into pb from public.profils where user_id = b and actif;
  if pa is null or pb is null or a = b or pa.entreprise_code <> pb.entreprise_code then return false; end if;
  if pa.role in ('developpeur', 'concepteur') or pb.role in ('developpeur', 'concepteur') then return true; end if;
  na := private.niveau_role(pa.role); nb := private.niveau_role(pb.role);
  if pb.role = 'secretaire' then return na <= 5; end if;
  if nb < na - 2 then return false; end if;
  if na >= 4 and nb >= 4 and not (pa.chantiers && pb.chantiers) then return false; end if;
  return true;
end $$;

-- Dans un groupe (éventuellement multi-entreprises), il suffit d'en être membre
create or replace function private.peut_envoyer(conv_id text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c public.conversations; moi uuid := (select auth.uid()); autre uuid;
begin
  select * into c from public.conversations where id = conv_id;
  if c is null or not (moi = any (c.participants)) or private.mon_entreprise() is null then return false; end if;
  if c.type = 'groupe' then return true; end if;
  if c.entreprise_code is distinct from private.mon_entreprise() then return false; end if;
  select p into autre from unnest(c.participants) p where p <> moi limit 1;
  return private.peut_ecrire_a(moi, autre) or c.ouverte_par = autre;
end $$;

drop policy "messages : envoi selon la hiérarchie" on public.messages;
create policy "messages : envoi selon la hiérarchie" on public.messages
  for insert to authenticated with check (
    auteur_id = (select auth.uid())
    and entreprise_code = (select c.entreprise_code from public.conversations c where c.id = conversation_id)
    and private.peut_envoyer(conversation_id));

drop policy "messagerie : lecture par les participants" on storage.objects;
create policy "messagerie : lecture par les participants" on storage.objects
  for select to authenticated using (bucket_id = 'messagerie' and private.participe((storage.foldername(name))[2]));

drop function public.entreprise_existe(text);
create function public.entreprise_existe(p_code text)
returns table (code text, raison_sociale text, sigle text, type text)
language sql stable security definer set search_path = '' as $$
  select e.code, e.raison_sociale, e.sigle, e.type from public.entreprises e where e.code = upper(p_code) and e.actif
$$;
revoke execute on function public.entreprise_existe(text) from public;
grant execute on function public.entreprise_existe(text) to anon, authenticated;

-- assurer_groupes : + discussion « Direction du groupe » (voir le corps complet dans le projet Supabase)
-- stats_entreprises : console des concepteurs (refuse toute autre personne)
-- mes_conversations : liste des conversations en une requête (dernier message + non-lus)
create function public.stats_entreprises()
returns table (code text, raison_sociale text, sigle text, type text, parent_code text, actif boolean,
               cree_le timestamptz, nb_comptes bigint, nb_messages bigint, derniere_activite timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.est_concepteur() then raise exception 'Réservé aux concepteurs' using errcode = '42501'; end if;
  return query
    select e.code, e.raison_sociale, e.sigle, e.type, e.parent_code, e.actif, e.cree_le,
           (select count(*) from public.profils p where p.entreprise_code = e.code),
           (select count(*) from public.messages m where m.entreprise_code = e.code),
           (select max(m.envoye_le) from public.messages m where m.entreprise_code = e.code)
    from public.entreprises e order by e.type desc, e.cree_le;
end $$;

create function public.mes_conversations()
returns table (id text, entreprise_code text, type text, nom text, sous_titre text, chantier_id text,
               participants uuid[], ouverte_par uuid, dernier_texte text, dernieres_pieces jsonb,
               dernier_auteur uuid, dernier_le timestamptz, non_lus bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.entreprise_code, c.type, c.nom, c.sous_titre, c.chantier_id, c.participants, c.ouverte_par,
         d.texte, d.pieces, d.auteur_id, d.envoye_le,
         (select count(*) from public.messages m
           where m.conversation_id = c.id and m.auteur_id <> (select auth.uid())
             and not exists (select 1 from public.lectures l where l.message_id = m.id and l.user_id = (select auth.uid())))
  from public.conversations c
  left join lateral (select m.texte, m.pieces, m.auteur_id, m.envoye_le from public.messages m
                     where m.conversation_id = c.id order by m.envoye_le desc limit 1) d on true
  where (select auth.uid()) = any (c.participants)
  order by d.envoye_le desc nulls last, c.nom
$$;
revoke execute on function public.stats_entreprises(), public.mes_conversations() from public, anon;
grant execute on function public.stats_entreprises(), public.mes_conversations() to authenticated;
create index if not exists lectures_utilisateur_idx on public.lectures (user_id, message_id);
create index if not exists messages_auteur_idx on public.messages (conversation_id, auteur_id);
