-- =====================================================================
-- 0015 — Messagerie « comme WhatsApp » (version 0.19)
--
-- Fonctions : répondre à un message (citation), réactions, modifier (15 min), supprimer pour tous (48 h),
-- transférer, épingler (3 au plus par conversation), accusés « reçu » (✓✓) en plus de « lu » (✓✓ bleu).
--
-- Sécurité : CHIFFREMENT DE BOUT EN BOUT (comme WhatsApp, principe du chiffrement hybride) :
--   - chaque appareil crée sa paire de clés (ECDH P-256) ; la clé PRIVÉE ne quitte jamais l'appareil
--     (non exportable) ; la clé PUBLIQUE est publiée dans « cles_appareils » ;
--   - chaque message est chiffré (AES-256-GCM) avec une clé aléatoire, elle-même chiffrée pour chaque
--     appareil des participants (clé éphémère ECDH par message) : colonne « chiffre » ;
--   - le serveur ne stocke que du texte chiffré et des pièces jointes chiffrées : il ne peut pas les lire,
--     les concepteurs et la maintenance non plus.
-- Les règles existantes restent : qui peut écrire à qui (hiérarchie), lecture par les participants seulement.
-- Aucune modification directe d'un message : seulement par les fonctions ci-dessous (auteur, délais).
-- =====================================================================

-- ---------- 1. Colonnes des messages ----------
alter table public.messages
  add column if not exists repond_a uuid references public.messages(id) on delete set null,
  add column if not exists modifie_le timestamptz,
  add column if not exists supprime_pour_tous boolean not null default false,
  add column if not exists transfere boolean not null default false,
  add column if not exists chiffre jsonb,
  add column if not exists epingle_le timestamptz,
  add column if not exists epingle_par uuid;

-- Texte : 4 000 caractères en clair ; un texte chiffré (base64) est plus long
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'c'
           and pg_get_constraintdef(oid) like '%texte%' loop
    execute format('alter table public.messages drop constraint %I', c);
  end loop;
end $$;
alter table public.messages add constraint messages_texte_longueur
  check (char_length(texte) <= case when chiffre is null then 4000 else 16000 end);
alter table public.messages add constraint messages_chiffre_taille
  check (chiffre is null or (jsonb_typeof(chiffre) = 'object' and pg_column_size(chiffre) <= 65536));

/** À l'envoi : citation dans la même conversation ; champs réservés aux fonctions du serveur */
create or replace function private.verifier_message()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if; -- fonctions du serveur
  if new.modifie_le is not null or new.supprime_pour_tous or new.epingle_le is not null or new.epingle_par is not null then
    raise exception 'Champs réservés au serveur' using errcode = '42501';
  end if;
  if new.repond_a is not null and not exists (select 1 from public.messages m where m.id = new.repond_a and m.conversation_id = new.conversation_id) then
    raise exception 'Citation d''un message d''une autre conversation' using errcode = '22023';
  end if;
  if new.chiffre is not null and (new.chiffre->>'v' is distinct from '1' or jsonb_typeof(new.chiffre->'cles') <> 'object') then
    raise exception 'Enveloppe de chiffrement invalide' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists verifier_message on public.messages;
create trigger verifier_message before insert on public.messages for each row execute function private.verifier_message();

-- ---------- 2. Clés publiques des appareils (chiffrement de bout en bout) ----------
create table if not exists public.cles_appareils (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  appareil_id text not null check (appareil_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  entreprise_code text not null references public.entreprises(code) on delete cascade,
  cle_publique jsonb not null check (cle_publique->>'kty' = 'EC' and cle_publique->>'crv' = 'P-256' and not cle_publique ? 'd'),
  cree_le timestamptz not null default now(),
  vu_le timestamptz not null default now(),
  primary key (user_id, appareil_id)
);
alter table public.cles_appareils enable row level security;
-- Les clés publiques ne sont pas secrètes : lisibles par l'entreprise (et la direction du groupe pour ses discussions)
create policy "cles_appareils : lecture entreprise et groupe" on public.cles_appareils for select to authenticated
  using (entreprise_code = (select private.mon_entreprise()) or entreprise_code in (select private.entreprises_du_groupe()));
create policy "cles_appareils : publier sa clé" on public.cles_appareils for insert to authenticated
  with check (user_id = (select auth.uid()) and entreprise_code = (select private.mon_entreprise()));
create policy "cles_appareils : mettre à jour sa clé" on public.cles_appareils for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and entreprise_code = (select private.mon_entreprise()));
create policy "cles_appareils : retirer sa clé" on public.cles_appareils for delete to authenticated using (user_id = (select auth.uid()));

/** 5 appareils au plus par personne : le plus ancien est retiré (limite la taille des enveloppes) */
create or replace function private.limiter_appareils()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cles_appareils where user_id = new.user_id and appareil_id in (
    select appareil_id from public.cles_appareils where user_id = new.user_id order by vu_le desc offset 5);
  return new;
end $$;
drop trigger if exists limiter_appareils on public.cles_appareils;
create trigger limiter_appareils after insert on public.cles_appareils for each row execute function private.limiter_appareils();

-- Un compte désactivé n'a plus de clé : on ne chiffre plus pour lui
create or replace function private.retirer_cles_compte_inactif()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.actif then delete from public.cles_appareils where user_id = new.user_id; end if;
  return new;
end $$;
drop trigger if exists retirer_cles_compte_inactif on public.profils;
create trigger retirer_cles_compte_inactif after update of actif on public.profils for each row execute function private.retirer_cles_compte_inactif();

-- ---------- 3. Réactions et accusés de réception ----------
create table if not exists public.reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '👏', '✅')),
  cree_le timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.reactions enable row level security;
create policy "reactions : visibles des participants" on public.reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and private.participe(m.conversation_id)));
create policy "reactions : réagir" on public.reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.messages m where m.id = message_id
    and not m.supprime_pour_tous and private.participe(m.conversation_id)));
create policy "reactions : changer sa réaction" on public.reactions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "reactions : retirer sa réaction" on public.reactions for delete to authenticated using (user_id = (select auth.uid()));

create table if not exists public.receptions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recu_le timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.receptions enable row level security;
create policy "receptions : visibles des participants" on public.receptions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and private.participe(m.conversation_id)));
create policy "receptions : accusé personnel" on public.receptions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.messages m where m.id = message_id and private.participe(m.conversation_id)));

-- ---------- 4. Modifier, supprimer pour tous, épingler (fonctions du serveur) ----------
/** Modifier son message : 15 minutes après l'envoi, texte seulement (nouvelle enveloppe si chiffré) */
create or replace function public.modifier_message(p_id uuid, p_texte text, p_chiffre jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_id for update;
  if m.id is null or m.auteur_id <> (select auth.uid()) or not private.participe(m.conversation_id) or not private.peut_envoyer(m.conversation_id) then
    raise exception 'Modification non autorisée' using errcode = '42501';
  end if;
  if m.supprime_pour_tous then raise exception 'Message supprimé' using errcode = '22023'; end if;
  if m.envoye_le < now() - interval '15 minutes' then raise exception 'Un message se modifie dans les 15 minutes après son envoi' using errcode = '22023'; end if;
  if coalesce(trim(p_texte), '') = '' then raise exception 'Texte vide' using errcode = '22023'; end if;
  if (m.chiffre is null) <> (p_chiffre is null) then raise exception 'Chiffrement incohérent' using errcode = '22023'; end if;
  if p_chiffre is not null and (p_chiffre->>'v' is distinct from '1' or pg_column_size(p_chiffre) > 65536) then
    raise exception 'Enveloppe de chiffrement invalide' using errcode = '22023';
  end if;
  if char_length(p_texte) > (case when p_chiffre is null then 4000 else 16000 end) then raise exception 'Texte trop long' using errcode = '22023'; end if;
  update public.messages set texte = p_texte, chiffre = p_chiffre, modifie_le = now() where id = p_id;
end $$;

/**
 * Supprimer pour tout le monde : l'auteur, dans les 48 heures. Le contenu est effacé du serveur
 * (« Ce message a été supprimé » reste visible). Renvoie les fichiers à retirer du stockage.
 */
create or replace function public.supprimer_message_pour_tous(p_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare m public.messages; chemins text[];
begin
  select * into m from public.messages where id = p_id for update;
  if m.id is null or m.auteur_id <> (select auth.uid()) or not private.participe(m.conversation_id) then
    raise exception 'Suppression non autorisée' using errcode = '42501';
  end if;
  if m.envoye_le < now() - interval '48 hours' then raise exception 'Un message se supprime pour tous dans les 48 heures' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(m.pieces) p where p->>'genre' = 'appel') then
    raise exception 'La trace d''un appel ne se supprime pas' using errcode = '22023';
  end if;
  select coalesce(array_agg(p->>'chemin'), '{}') into chemins from jsonb_array_elements(m.pieces) p where p->>'chemin' is not null;
  update public.messages set texte = '', pieces = '[]'::jsonb, chiffre = null, supprime_pour_tous = true, modifie_le = now(),
    epingle_le = null, epingle_par = null where id = p_id;
  delete from public.reactions where message_id = p_id;
  return chemins;
end $$;

/** Épingler / désépingler : tout participant qui peut écrire ; 3 messages épinglés au plus (le plus ancien sort) */
create or replace function public.epingler_message(p_id uuid, p_epingle boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_id for update;
  if m.id is null or not private.participe(m.conversation_id) or not private.peut_envoyer(m.conversation_id) or m.supprime_pour_tous then
    raise exception 'Épinglage non autorisé' using errcode = '42501';
  end if;
  if p_epingle then
    update public.messages set epingle_le = now(), epingle_par = (select auth.uid()) where id = p_id;
    update public.messages set epingle_le = null, epingle_par = null where id in (
      select id from public.messages where conversation_id = m.conversation_id and epingle_le is not null order by epingle_le desc offset 3);
  else
    update public.messages set epingle_le = null, epingle_par = null where id = p_id;
  end if;
end $$;

revoke execute on function public.modifier_message(uuid, text, jsonb) from public, anon;
revoke execute on function public.supprimer_message_pour_tous(uuid) from public, anon;
revoke execute on function public.epingler_message(uuid, boolean) from public, anon;
grant execute on function public.modifier_message(uuid, text, jsonb) to authenticated;
grant execute on function public.supprimer_message_pour_tous(uuid) to authenticated;
grant execute on function public.epingler_message(uuid, boolean) to authenticated;

-- Fichiers d'un message supprimé pour tous : l'auteur peut les retirer du stockage
drop policy if exists "messagerie : suppression par l'auteur" on storage.objects;
create policy "messagerie : suppression par l'auteur" on storage.objects for delete to authenticated
  using (bucket_id = 'messagerie' and owner_id = (select auth.uid())::text);

-- Pièces jointes chiffrées : contenu opaque pour le serveur
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'application/octet-stream')
where id = 'messagerie' and allowed_mime_types is not null and not ('application/octet-stream' = any (allowed_mime_types));

-- ---------- 5. Liste des conversations : dernier message (chiffré ou non, supprimé ou non) ----------
drop function if exists public.mes_conversations();
create function public.mes_conversations()
returns table(id text, entreprise_code text, type text, nom text, sous_titre text, chantier_id text, participants uuid[], ouverte_par uuid,
              dernier_texte text, dernieres_pieces jsonb, dernier_auteur uuid, dernier_le timestamptz, non_lus bigint,
              dernier_chiffre jsonb, dernier_supprime boolean, dernier_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.id, c.entreprise_code, c.type, c.nom, c.sous_titre, c.chantier_id, c.participants, c.ouverte_par,
         d.texte, d.pieces, d.auteur_id, d.envoye_le,
         (select count(*) from public.messages m
           where m.conversation_id = c.id and m.auteur_id <> (select auth.uid())
             and not exists (select 1 from public.lectures l where l.message_id = m.id and l.user_id = (select auth.uid()))),
         d.chiffre, d.supprime_pour_tous, d.id
  from public.conversations c
  left join lateral (select m.id, m.texte, m.pieces, m.auteur_id, m.envoye_le, m.chiffre, m.supprime_pour_tous from public.messages m
                     where m.conversation_id = c.id order by m.envoye_le desc limit 1) d on true
  where (select auth.uid()) = any (c.participants) and private.aal_suffisant()
  order by d.envoye_le desc nulls last, c.nom
$$;
revoke execute on function public.mes_conversations() from public, anon;
grant execute on function public.mes_conversations() to authenticated;

-- ---------- 6. Temps réel : réactions, réceptions, modifications ----------
do $$ begin alter publication supabase_realtime add table public.reactions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.receptions; exception when duplicate_object then null; end $$;
