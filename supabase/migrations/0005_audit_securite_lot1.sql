-- =====================================================================
-- Build Tracking Pro — migration 0005 (version 0.8) : corrections de l'audit de sécurité, lot 1
--   A1  : fin des comptes « maintenance » à mot de passe partagé -> accès support temporaire
--         demandé par un concepteur, ACCORDÉ par le DG, limité dans le temps et journalisé
--   A7  : journal d'audit serveur non modifiable (qui, quoi, quand, avant / après)
--   A11 : « entreprise_existe » ne donne plus la raison sociale + limite d'essais par adresse IP
--   A13 : contenu des pièces jointes vérifié par le serveur (plus de faux « appel manqué »)
--   A14 : le mot de passe temporaire doit VRAIMENT avoir été changé (vérifié par le serveur)
--   +   : canal de présence (« en ligne », « écrit… ») réservé aux membres de l'entreprise
-- =====================================================================

-- ---------------------------------------------------------------------
-- A7. Journal d'audit : une ligne par modification importante.
--     Lecture : DG et DAF de l'entreprise, concepteurs. Personne ne peut le modifier ni l'effacer
--     depuis l'application (aucune règle d'écriture). Conservation : au moins 1 an (pas de purge).
-- ---------------------------------------------------------------------
create table if not exists public.journal_audit (
  id bigint generated always as identity primary key,
  date timestamptz not null default now(),
  entreprise_code text,
  user_id uuid references auth.users(id) on delete set null,
  identifiant text,          -- gardé même si le compte est supprimé plus tard
  action text not null,      -- ex. "profils.modification", "reinit_mdp", "acces_support.accorde"
  cible text,                -- identifiant de la ligne ou du compte concerné
  avant jsonb,
  apres jsonb
);
create index if not exists journal_audit_entreprise_idx on public.journal_audit (entreprise_code, date desc);
alter table public.journal_audit enable row level security;
create policy "journal audit : direction de l'entreprise et concepteurs" on public.journal_audit
  for select to authenticated using (
    (select private.est_concepteur())
    or (entreprise_code = (select private.mon_entreprise())
        and exists (select 1 from public.profils p where p.user_id = (select auth.uid()) and p.actif and p.role in ('dg', 'daf')))
  );

-- Écrit une ligne de journal (utilisé par les déclencheurs et les fonctions du serveur)
create or replace function private.journaliser(p_entreprise text, p_action text, p_cible text, p_avant jsonb, p_apres jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.journal_audit (entreprise_code, user_id, identifiant, action, cible, avant, apres)
  select p_entreprise, (select auth.uid()), (select identifiant from public.profils where user_id = (select auth.uid())),
         p_action, p_cible, p_avant, p_apres
$$;

-- Déclencheur générique : enregistre les écritures faites DIRECTEMENT par un utilisateur connecté.
-- (Les écritures de la fonction serveur "gerer-comptes" sont journalisées par elle-même, avec l'auteur.)
create or replace function private.auditer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ligne jsonb := to_jsonb(coalesce(new, old));
begin
  if (select auth.uid()) is null then return coalesce(new, old); end if;
  perform private.journaliser(
    coalesce(ligne->>'entreprise_code', ligne->>'code'),
    tg_table_name || '.' || lower(tg_op),
    coalesce(ligne->>'id', ligne->>'local_id', ligne->>'code'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

drop trigger if exists audit_profils on public.profils;
create trigger audit_profils after insert or update or delete on public.profils for each row execute function private.auditer();
drop trigger if exists audit_entreprises on public.entreprises;
create trigger audit_entreprises after insert or update or delete on public.entreprises for each row execute function private.auditer();

-- ---------------------------------------------------------------------
-- A1. Accès support temporaire
--     1. un concepteur (double authentification faite) le DEMANDE pour une entreprise, avec un motif ;
--     2. le DG de l'entreprise l'ACCORDE pour une durée limitée (ou le refuse) ;
--     3. pendant cette durée, le concepteur voit les comptes et peut réinitialiser un mot de passe ;
--     4. le DG peut le retirer à tout moment. Tout est journalisé.
-- ---------------------------------------------------------------------
create table if not exists public.acces_support (
  id uuid primary key default gen_random_uuid(),
  entreprise_code text not null references public.entreprises(code) on delete cascade,
  concepteur uuid not null references auth.users(id) on delete cascade,
  concepteur_nom text not null,
  motif text not null check (length(motif) between 5 and 300),
  duree_heures int not null default 24 check (duree_heures between 1 and 72),
  statut text not null default 'demande' check (statut in ('demande', 'accorde', 'refuse', 'retire')),
  demande_le timestamptz not null default now(),
  decide_par uuid references auth.users(id) on delete set null,
  decide_le timestamptz,
  expire_le timestamptz
);
create index if not exists acces_support_entreprise_idx on public.acces_support (entreprise_code, statut);
alter table public.acces_support enable row level security;
create policy "acces support : concepteurs et DG de l'entreprise" on public.acces_support
  for select to authenticated using (
    (select private.est_concepteur())
    or (entreprise_code = (select private.mon_entreprise())
        and exists (select 1 from public.profils p where p.user_id = (select auth.uid()) and p.actif and p.role = 'dg'))
  );

/** Vrai si le concepteur connecté (double authentification faite) a un accès support EN COURS pour l'entreprise */
create or replace function private.support_actif(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.est_concepteur() and exists (
    select 1 from public.acces_support s
    where s.entreprise_code = p_code and s.concepteur = (select auth.uid()) and s.statut = 'accorde' and s.expire_le > now())
$$;

create or replace function public.demander_acces_support(p_code text, p_motif text, p_heures int default 24)
returns uuid language plpgsql security definer set search_path = '' as $$
declare nouvel uuid; nom text;
begin
  if not private.est_concepteur() then raise exception 'Réservé aux concepteurs (double authentification)' using errcode = '42501'; end if;
  if not exists (select 1 from public.entreprises where code = p_code and type = 'client') then
    raise exception 'Entreprise introuvable' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.acces_support where entreprise_code = p_code and concepteur = (select auth.uid())
             and (statut = 'demande' or (statut = 'accorde' and expire_le > now()))) then
    raise exception 'Une demande est déjà en cours pour cette entreprise' using errcode = 'P0001';
  end if;
  select coalesce(p.nom, p.identifiant) into nom from public.profils p where p.user_id = (select auth.uid());
  insert into public.acces_support (entreprise_code, concepteur, concepteur_nom, motif, duree_heures)
  values (p_code, (select auth.uid()), nom, left(trim(p_motif), 300), greatest(1, least(coalesce(p_heures, 24), 72)))
  returning id into nouvel;
  perform private.journaliser(p_code, 'acces_support.demande', nouvel::text, null, jsonb_build_object('motif', p_motif, 'heures', p_heures));
  return nouvel;
end $$;

create or replace function public.decider_acces_support(p_id uuid, p_accorde boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.acces_support;
begin
  select * into s from public.acces_support where id = p_id for update;
  if s is null or s.entreprise_code <> private.mon_entreprise()
     or not exists (select 1 from public.profils where user_id = (select auth.uid()) and actif and role = 'dg') then
    raise exception 'Réservé au Directeur général de l''entreprise' using errcode = '42501';
  end if;
  if s.statut <> 'demande' then raise exception 'Cette demande a déjà été traitée' using errcode = 'P0001'; end if;
  update public.acces_support
     set statut = case when p_accorde then 'accorde' else 'refuse' end, decide_par = (select auth.uid()), decide_le = now(),
         expire_le = case when p_accorde then now() + make_interval(hours => s.duree_heures) end
   where id = p_id;
  perform private.journaliser(s.entreprise_code, case when p_accorde then 'acces_support.accorde' else 'acces_support.refuse' end,
                              p_id::text, null, jsonb_build_object('concepteur', s.concepteur_nom, 'heures', s.duree_heures));
end $$;

-- Retirer un accès (le DG de l'entreprise, ou le concepteur lui-même quand il a fini)
create or replace function public.retirer_acces_support(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.acces_support;
begin
  select * into s from public.acces_support where id = p_id for update;
  if s is null or not (
       s.concepteur = (select auth.uid())
       or (s.entreprise_code = private.mon_entreprise() and exists (select 1 from public.profils where user_id = (select auth.uid()) and actif and role = 'dg'))) then
    raise exception 'Non autorisé' using errcode = '42501';
  end if;
  update public.acces_support set statut = 'retire', expire_le = least(coalesce(expire_le, now()), now()) where id = p_id and statut in ('demande', 'accorde');
  perform private.journaliser(s.entreprise_code, 'acces_support.retire', p_id::text, null, null);
end $$;

-- Pendant un accès support, le concepteur voit les comptes de l'entreprise (et rien d'autre)
create policy "profils : acces support en cours" on public.profils
  for select to authenticated using ((select private.support_actif(entreprise_code)));

revoke execute on function public.demander_acces_support(text, text, int), public.decider_acces_support(uuid, boolean),
  public.retirer_acces_support(uuid) from public, anon;
grant execute on function public.demander_acces_support(text, text, int), public.decider_acces_support(uuid, boolean),
  public.retirer_acces_support(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- A11. Écran du code entreprise : seulement le sigle et le type, et 20 essais par adresse IP
--      toutes les 10 minutes (contre l'énumération des codes et des clients).
-- ---------------------------------------------------------------------
create table if not exists private.essais_code (ip text not null, date timestamptz not null default now());
create index if not exists essais_code_idx on private.essais_code (ip, date);

drop function if exists public.entreprise_existe(text);
create function public.entreprise_existe(p_code text)
returns table(code text, sigle text, type text) language plpgsql security definer set search_path = '' as $$
declare
  entetes json := nullif(current_setting('request.headers', true), '')::json;
  adresse text := coalesce(entetes->>'cf-connecting-ip', split_part(entetes->>'x-forwarded-for', ',', 1), 'inconnue');
begin
  delete from private.essais_code where date < now() - interval '1 hour';
  if (select count(*) from private.essais_code e where e.ip = adresse and e.date > now() - interval '10 minutes') >= 20 then
    raise exception 'Trop d''essais. Réessayez dans quelques minutes.' using errcode = 'P0001';
  end if;
  insert into private.essais_code (ip) values (adresse);
  return query select e.code, e.sigle, e.type from public.entreprises e where e.code = upper(p_code) and e.actif;
end $$;
grant execute on function public.entreprise_existe(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- A13. Pièces jointes écrites par le téléphone : format vérifié. Le genre « appel » est réservé
--      aux fonctions du serveur (qui s'exécutent avec un autre rôle que l'utilisateur).
-- ---------------------------------------------------------------------
-- Fichier présent dans le stockage ? (fonction à part : le déclencheur, lui, s'exécute avec le rôle de l'appelant)
create or replace function private.objet_existe(p_chemin text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from storage.objects o where o.bucket_id = 'messagerie' and o.name = p_chemin)
$$;

-- SECURITY INVOKER (par défaut) : current_user = "authenticated" pour une écriture du téléphone,
-- mais = propriétaire des fonctions pour les écritures faites par lancer_appel, terminer_appel...
create or replace function private.verifier_pieces()
returns trigger language plpgsql set search_path = '' as $$
declare p jsonb;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if; -- fonctions du serveur
  if jsonb_typeof(coalesce(new.pieces, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(new.pieces, '[]'::jsonb)) > 10 then
    raise exception 'Pièces jointes invalides' using errcode = '22023';
  end if;
  for p in select * from jsonb_array_elements(coalesce(new.pieces, '[]'::jsonb)) loop
    if coalesce(p->>'genre', '') not in ('image', 'document', 'audio')
       or coalesce(p->>'chemin', '') not like new.entreprise_code || '/' || new.conversation_id || '/%'
       or coalesce(p->>'chemin', '') like '%..%'
       or not private.objet_existe(p->>'chemin') then
      raise exception 'Pièce jointe invalide' using errcode = '22023';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists verifier_pieces on public.messages;
create trigger verifier_pieces before insert on public.messages for each row execute function private.verifier_pieces();

-- ---------------------------------------------------------------------
-- A14. Mot de passe temporaire : on garde l'empreinte du mot de passe donné (table privée,
--      jamais lisible par l'application). « mot_de_passe_choisi » refuse si elle n'a pas changé.
-- ---------------------------------------------------------------------
create table if not exists private.mdp_temporaires (user_id uuid primary key, empreinte text not null, depuis timestamptz not null default now());

create or replace function private.noter_mdp_temporaire()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.doit_changer_mdp then
    insert into private.mdp_temporaires (user_id, empreinte)
    select new.user_id, u.encrypted_password from auth.users u where u.id = new.user_id
    on conflict (user_id) do update set empreinte = excluded.empreinte, depuis = now();
  end if;
  return new;
end $$;
drop trigger if exists noter_mdp_temporaire on public.profils;
create trigger noter_mdp_temporaire after insert or update of doit_changer_mdp on public.profils
  for each row execute function private.noter_mdp_temporaire();

create or replace function public.mot_de_passe_choisi()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.mdp_temporaires t join auth.users u on u.id = t.user_id
             where t.user_id = (select auth.uid()) and u.encrypted_password = t.empreinte) then
    raise exception 'Le mot de passe temporaire n''a pas été changé' using errcode = 'P0001';
  end if;
  delete from private.mdp_temporaires where user_id = (select auth.uid());
  update public.profils set doit_changer_mdp = false where user_id = (select auth.uid());
end $$;

-- Comptes qui ont DÉJÀ un mot de passe temporaire : on prend leur empreinte actuelle
insert into private.mdp_temporaires (user_id, empreinte)
select p.user_id, u.encrypted_password from public.profils p join auth.users u on u.id = p.user_id where p.doit_changer_mdp
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------
-- Canal de présence « presence-<code> » : PRIVÉ, réservé aux membres de l'entreprise
-- (avant : n'importe qui connaissant la clé publique et le code pouvait voir qui est en ligne).
-- ---------------------------------------------------------------------
create policy "presence : membres de l'entreprise (lecture)" on realtime.messages
  for select to authenticated using ((select realtime.topic()) = 'presence-' || (select private.mon_entreprise()));
create policy "presence : membres de l'entreprise (envoi)" on realtime.messages
  for insert to authenticated with check ((select realtime.topic()) = 'presence-' || (select private.mon_entreprise()));
