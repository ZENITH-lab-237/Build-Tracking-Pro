-- =====================================================================
-- Build Tracking Pro — Structure du serveur Supabase (état de la version 0.5)
-- Messagerie hiérarchique + registre des entreprises + profils des comptes.
-- Ce fichier regroupe les migrations appliquées au projet (messagerie_schema,
-- messagerie_stockage, messagerie_fonctions_privees, profils_mot_de_passe_temporaire).
-- =====================================================================

-- ---------- Tables ----------
create table public.entreprises (
  code text primary key check (code ~ '^[A-Z0-9-]{3,20}$'),
  raison_sociale text not null,
  sigle text not null,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create table public.profils (
  user_id uuid primary key references auth.users (id) on delete cascade,
  entreprise_code text not null references public.entreprises (code),
  local_id text not null,            -- identifiant du compte dans l'application (ex. u_chf1)
  identifiant text not null,         -- identifiant de connexion (ex. chef.nkoulou)
  nom text not null,
  fonction text not null default '',
  role text not null,
  chantiers text[] not null default '{}',
  actif boolean not null default true,
  doit_changer_mdp boolean not null default false,
  unique (entreprise_code, identifiant),
  unique (entreprise_code, local_id)
);

create table public.conversations (
  id text primary key,
  entreprise_code text not null references public.entreprises (code),
  type text not null check (type in ('directe', 'groupe')),
  nom text, sous_titre text, chantier_id text,
  participants uuid[] not null,
  ouverte_par uuid,
  dernier_message_le timestamptz,
  cree_le timestamptz not null default now()
);
create index conversations_participants_idx on public.conversations using gin (participants);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id text not null references public.conversations (id) on delete cascade,
  entreprise_code text not null references public.entreprises (code),
  auteur_id uuid not null default auth.uid() references auth.users (id),
  texte text not null default '' check (char_length(texte) <= 4000),
  pieces jsonb not null default '[]'::jsonb,
  envoye_le timestamptz not null default now(),
  client_id text unique              -- évite les doublons quand un envoi hors ligne est renvoyé
);
create index messages_conversation_idx on public.messages (conversation_id, envoye_le);

create table public.lectures (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id),
  lu_le timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.entreprises enable row level security;
alter table public.profils enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.lectures enable row level security;

-- ---------- Fonctions de contrôle (schéma privé, non exposé par l'API) ----------
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.mon_entreprise() returns text
language sql stable security definer set search_path = '' as $$
  select entreprise_code from public.profils where user_id = (select auth.uid()) and actif
$$;

-- Niveaux hiérarchiques (mêmes valeurs que js/messagerie-regles.js)
create function private.niveau_role(r text) returns int
language sql immutable set search_path = '' as $$
  select case r
    when 'dg' then 1
    when 'daf' then 2 when 'directeur_technique' then 2 when 'secretaire' then 2
    when 'directeur_travaux' then 3 when 'comptable' then 3 when 'responsable_achats' then 3
    when 'qhse' then 3 when 'responsable_materiel' then 3
    when 'conducteur' then 4
    when 'chef_chantier' then 5 when 'magasinier' then 5
    when 'equipe' then 6
    when 'developpeur' then 0
    else 6 end
$$;

-- "a" peut-il ouvrir une conversation avec "b" ?
create function private.peut_ecrire_a(a uuid, b uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare pa public.profils; pb public.profils; na int; nb int;
begin
  select * into pa from public.profils where user_id = a and actif;
  select * into pb from public.profils where user_id = b and actif;
  if pa is null or pb is null or a = b or pa.entreprise_code <> pb.entreprise_code then return false; end if;
  if pa.role = 'developpeur' or pb.role = 'developpeur' then return true; end if;              -- support technique
  na := private.niveau_role(pa.role); nb := private.niveau_role(pb.role);
  if pb.role = 'secretaire' then return na <= 5; end if;                                        -- secrétariat relais
  if nb < na - 2 then return false; end if;                                                     -- 2 niveaux maximum
  if na >= 4 and nb >= 4 and not (pa.chantiers && pb.chantiers) then return false; end if;      -- chantiers communs
  return true;
end $$;

-- L'utilisateur connecté peut-il écrire dans cette conversation ?
create function private.peut_envoyer(conv_id text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c public.conversations; moi uuid := (select auth.uid()); autre uuid;
begin
  select * into c from public.conversations where id = conv_id;
  if c is null or not (moi = any (c.participants)) then return false; end if;
  if c.entreprise_code is distinct from private.mon_entreprise() then return false; end if;
  if c.type = 'groupe' then return true; end if;
  select p into autre from unnest(c.participants) p where p <> moi limit 1;
  return private.peut_ecrire_a(moi, autre) or c.ouverte_par = autre;                          -- réponse toujours possible
end $$;

create function private.participe(conv_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversations where id = conv_id and (select auth.uid()) = any (participants))
$$;

grant execute on all functions in schema private to authenticated;

-- ---------- Règles d'accès (RLS) ----------
create policy "entreprise : lecture par ses membres" on public.entreprises
  for select to authenticated using (code = (select private.mon_entreprise()));
create policy "profils : lecture dans son entreprise" on public.profils
  for select to authenticated using (entreprise_code = (select private.mon_entreprise()));
create policy "conversations : lecture par les participants" on public.conversations
  for select to authenticated using ((select auth.uid()) = any (participants));
create policy "messages : lecture par les participants" on public.messages
  for select to authenticated using (private.participe(conversation_id));
create policy "messages : envoi selon la hiérarchie" on public.messages
  for insert to authenticated with check (
    auteur_id = (select auth.uid()) and entreprise_code = (select private.mon_entreprise())
    and private.peut_envoyer(conversation_id));
create policy "lectures : visibles des participants" on public.lectures
  for select to authenticated using (
    exists (select 1 from public.messages m where m.id = message_id and private.participe(m.conversation_id)));
create policy "lectures : accusé de lecture personnel" on public.lectures
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.messages m where m.id = message_id and private.participe(m.conversation_id)));
-- Aucune règle update/delete : un message envoyé ne se modifie pas et ne se supprime pas.

-- ---------- Fonctions appelées par l'application ----------
create function public.entreprise_existe(p_code text)
returns table (code text, raison_sociale text, sigle text)
language sql stable security definer set search_path = '' as $$
  select e.code, e.raison_sociale, e.sigle from public.entreprises e where e.code = upper(p_code) and e.actif
$$;

create function public.ouvrir_conversation(p_destinataire uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare moi uuid := (select auth.uid()); cid text; ent text := private.mon_entreprise();
begin
  if not private.peut_ecrire_a(moi, p_destinataire) then
    raise exception 'Destinataire non autorisé par les règles de communication' using errcode = '42501';
  end if;
  cid := 'dm_' || least(moi::text, p_destinataire::text) || '__' || greatest(moi::text, p_destinataire::text);
  insert into public.conversations (id, entreprise_code, type, participants, ouverte_par)
  values (cid, ent, 'directe', array[moi, p_destinataire], moi) on conflict (id) do nothing;
  return cid;
end $$;

-- Groupes : membres calculés par le serveur (la direction générale n'est pas dans les groupes chantier)
create function public.assurer_groupes(p_chantiers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ent text := private.mon_entreprise(); ch jsonb; membres uuid[];
begin
  if ent is null then return; end if;
  for ch in select * from jsonb_array_elements(coalesce(p_chantiers, '[]'::jsonb)) loop
    select coalesce(array_agg(user_id), '{}') into membres from public.profils
      where entreprise_code = ent and actif
        and ((ch->>'id') = any (chantiers) or role in ('directeur_travaux', 'directeur_technique', 'qhse'));
    insert into public.conversations (id, entreprise_code, type, nom, sous_titre, chantier_id, participants)
    values ('grp_' || ent || '_' || (ch->>'id'), ent, 'groupe', left(ch->>'nom', 120), 'Groupe du chantier', ch->>'id', membres)
    on conflict (id) do update set participants = excluded.participants, nom = excluded.nom;
  end loop;
  select coalesce(array_agg(user_id), '{}') into membres from public.profils
    where entreprise_code = ent and actif and role in ('dg', 'daf', 'directeur_technique', 'directeur_travaux', 'comptable', 'secretaire');
  insert into public.conversations (id, entreprise_code, type, nom, sous_titre, participants)
  values ('grp_' || ent || '_direction', ent, 'groupe', 'Direction', 'Comité de direction', membres)
  on conflict (id) do update set participants = excluded.participants;
end $$;

create function public.mot_de_passe_choisi() returns void
language sql security definer set search_path = '' as $$
  update public.profils set doit_changer_mdp = false where user_id = (select auth.uid())
$$;

create function public.maj_dernier_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set dernier_message_le = new.envoye_le where id = new.conversation_id;
  return new;
end $$;
create trigger messages_dernier after insert on public.messages
  for each row execute function public.maj_dernier_message();

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.entreprise_existe(text) to anon, authenticated;
grant execute on function public.ouvrir_conversation(uuid), public.assurer_groupes(jsonb), public.mot_de_passe_choisi() to authenticated;

-- ---------- Temps réel ----------
alter publication supabase_realtime add table public.messages, public.lectures, public.conversations;

-- ---------- Stockage privé des pièces jointes ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('messagerie', 'messagerie', false, 10485760, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv', 'image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg']);

create policy "messagerie : lecture par les participants" on storage.objects
  for select to authenticated using (
    bucket_id = 'messagerie' and (storage.foldername(name))[1] = (select private.mon_entreprise())
    and private.participe((storage.foldername(name))[2]));
create policy "messagerie : dépôt selon la hiérarchie" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'messagerie' and (storage.foldername(name))[1] = (select private.mon_entreprise())
    and private.peut_envoyer((storage.foldername(name))[2]));
