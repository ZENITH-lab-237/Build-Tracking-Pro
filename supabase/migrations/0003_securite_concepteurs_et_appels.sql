-- =====================================================================
-- Build Tracking Pro — migration 0003 (version 0.7)
--   1. Double authentification OBLIGATOIRE pour les comptes concepteurs
--   2. Journal de sécurité des concepteurs
--   3. Appels vocaux dans les conversations directes
-- (Déjà appliquée sur le projet Supabase ; ce fichier sert de référence et pour un nouveau projet.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Un concepteur n'a ses droits QUE si sa session a passé la double
--    authentification (jeton "aal2" = mot de passe + code à 6 chiffres).
--    Toutes les règles qui utilisent private.est_concepteur() en profitent.
-- ---------------------------------------------------------------------
create or replace function private.est_concepteur()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
     and exists (select 1 from public.profils p join public.entreprises e on e.code = p.entreprise_code
                 where p.user_id = (select auth.uid()) and p.actif and p.role = 'concepteur' and e.type = 'plateforme')
$$;

-- ---------------------------------------------------------------------
-- 2. Journal de sécurité : connexions des concepteurs et actions sensibles
--    (création d'entreprise, réinitialisations...). Lecture : concepteurs.
--    Écriture : seulement par le serveur (fonctions ci-dessous / gerer-comptes).
-- ---------------------------------------------------------------------
create table if not exists public.journal_securite (
  id bigint generated always as identity primary key,
  date timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  identifiant text,
  evenement text not null,
  detail text not null default '',
  appareil text not null default ''
);
alter table public.journal_securite enable row level security;
create policy "journal sécurité : lecture par les concepteurs" on public.journal_securite
  for select to authenticated using ((select private.est_concepteur()));

-- Appelée par l'application juste après la double authentification
create or replace function public.noter_connexion_concepteur(p_appareil text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.est_concepteur() then raise exception 'Réservé aux concepteurs' using errcode = '42501'; end if;
  insert into public.journal_securite (user_id, identifiant, evenement, detail, appareil)
  select p.user_id, p.identifiant, 'connexion', 'Connexion avec double authentification', left(coalesce(p_appareil, ''), 200)
  from public.profils p where p.user_id = (select auth.uid());
end $$;

-- ---------------------------------------------------------------------
-- 3. Appels vocaux. L'audio circule de téléphone à téléphone (WebRTC) ;
--    le serveur fait seulement « sonner » et relaie la signalisation sur un
--    canal temps réel PRIVÉ "appel:<id>" réservé aux deux interlocuteurs.
-- ---------------------------------------------------------------------
create table if not exists public.appels (
  id uuid primary key default gen_random_uuid(),
  entreprise_code text not null references public.entreprises(code),
  conversation_id text not null references public.conversations(id) on delete cascade,
  appelant uuid not null references auth.users(id),
  appele uuid not null references auth.users(id),
  statut text not null default 'sonne' check (statut in ('sonne', 'en_cours', 'termine', 'refuse', 'manque')),
  cree_le timestamptz not null default now(),
  debut timestamptz,
  fin timestamptz
);
create index if not exists appels_appele_idx on public.appels (appele, statut);
alter table public.appels enable row level security;
-- Lecture par les deux interlocuteurs ; aucune écriture directe (seulement par les fonctions)
create policy "appels : visibles des deux interlocuteurs" on public.appels
  for select to authenticated using ((select auth.uid()) = appelant or (select auth.uid()) = appele);
alter publication supabase_realtime add table public.appels;

-- Lancer un appel : mêmes règles que pour écrire un message (private.peut_envoyer)
create or replace function public.lancer_appel(p_conversation text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.conversations; moi uuid := (select auth.uid()); autre uuid; nouvel uuid;
begin
  select * into c from public.conversations where id = p_conversation;
  if c is null or c.type <> 'directe' or not private.peut_envoyer(p_conversation) then
    raise exception 'Appel non autorisé par les règles de communication' using errcode = '42501';
  end if;
  select p into autre from unnest(c.participants) p where p <> moi limit 1;
  -- Un appel encore en sonnerie depuis plus d'une minute est considéré comme manqué
  update public.appels set statut = 'manque', fin = now() where statut = 'sonne' and cree_le < now() - interval '1 minute';
  if exists (select 1 from public.appels where statut in ('sonne', 'en_cours') and (appelant = autre or appele = autre)) then
    raise exception 'Votre correspondant est déjà en ligne' using errcode = 'P0001';
  end if;
  insert into public.appels (entreprise_code, conversation_id, appelant, appele)
  values (c.entreprise_code, c.id, moi, autre) returning id into nouvel;
  return nouvel;
end $$;

-- Décrocher ou refuser ("for update" : une seule réponse prise en compte)
create or replace function public.repondre_appel(p_appel uuid, p_accepte boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.appels;
begin
  select * into a from public.appels where id = p_appel and appele = (select auth.uid()) and statut = 'sonne' for update;
  if a is null then raise exception 'Appel introuvable ou terminé' using errcode = 'P0001'; end if;
  if p_accepte then
    update public.appels set statut = 'en_cours', debut = now() where id = p_appel;
  else
    update public.appels set statut = 'refuse', fin = now() where id = p_appel;
    insert into public.messages (conversation_id, entreprise_code, auteur_id, pieces)
    values (a.conversation_id, a.entreprise_code, a.appelant, jsonb_build_array(jsonb_build_object('genre', 'appel', 'statut', 'refuse', 'nom', 'Appel refusé')));
  end if;
end $$;

-- Raccrocher : trace « Appel vocal · durée » ou « Appel manqué » dans la conversation
create or replace function public.terminer_appel(p_appel uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.appels; s text; d int;
begin
  select * into a from public.appels where id = p_appel and (select auth.uid()) in (appelant, appele) and statut in ('sonne', 'en_cours') for update;
  if a is null then return; end if;
  s := case when a.statut = 'en_cours' then 'termine' else 'manque' end;
  update public.appels set statut = s, fin = now() where id = p_appel;
  d := case when s = 'termine' then greatest(0, extract(epoch from now() - a.debut)::int) else 0 end;
  insert into public.messages (conversation_id, entreprise_code, auteur_id, pieces)
  values (a.conversation_id, a.entreprise_code, a.appelant,
          jsonb_build_array(jsonb_build_object('genre', 'appel', 'statut', s, 'duree', d, 'nom', case s when 'termine' then 'Appel vocal' else 'Appel manqué' end)));
end $$;

revoke execute on function public.lancer_appel(text), public.repondre_appel(uuid, boolean), public.terminer_appel(uuid),
  public.noter_connexion_concepteur(text) from public, anon;
grant execute on function public.lancer_appel(text), public.repondre_appel(uuid, boolean), public.terminer_appel(uuid),
  public.noter_connexion_concepteur(text) to authenticated;

-- Canal privé de signalisation "appel:<id>" : seulement les deux interlocuteurs, pendant l'appel
create or replace function private.membre_appel(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.appels a
                 where p_topic = 'appel:' || a.id::text and (select auth.uid()) in (a.appelant, a.appele)
                   and a.statut in ('sonne', 'en_cours'))
$$;
create policy "appels : lecture du canal privé" on realtime.messages
  for select to authenticated using (private.membre_appel((select realtime.topic())));
create policy "appels : envoi sur le canal privé" on realtime.messages
  for insert to authenticated with check (private.membre_appel((select realtime.topic())));
