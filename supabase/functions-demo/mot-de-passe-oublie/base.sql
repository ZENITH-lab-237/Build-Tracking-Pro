-- =====================================================================
-- « Mot de passe oublié ? » avec CODE DE SECOURS (web 0.21.6, natif 0.21.6)
--
-- PROVISOIRE et réservé au serveur de DÉMONSTRATION (jpuzsctvpphqaghncjvc). Ne JAMAIS l'installer
-- en production. À retirer au lancement : voir la fin de ce fichier et supabase/README.md.
--
-- Le code de secours n'est pas dans la base : seulement son empreinte (PBKDF2 + sel), écrite par
-- scripts/generer-code-secours.mjs. Seule la fonction serveur « mot-de-passe-oublie » lit ces tables.
-- =====================================================================

create table if not exists private.code_secours (
  seul boolean primary key default true check (seul),   -- une seule ligne
  sel text not null,
  empreinte text not null,
  iterations int not null check (iterations >= 100000),
  cree_le timestamptz not null default now()
);

create table if not exists private.essais_secours (
  id bigint generated always as identity primary key,
  ip text not null,
  date timestamptz not null default now(),
  reussi boolean not null default false
);
create index if not exists essais_secours_idx on private.essais_secours (date);
alter table private.code_secours enable row level security;    -- aucune règle : personne n'y accède directement
alter table private.essais_secours enable row level security;

-- Compte l'essai AVANT la vérification (des essais simultanés ne contournent pas la limite) :
--   5 erreurs par adresse en 15 minutes, 30 erreurs en 1 heure pour tout le monde.
create or replace function public.secours_essai(p_ip text)
returns table(essai bigint, sel text, empreinte text, iterations int)
language plpgsql security definer set search_path = '' as $$
declare
  adresse text := coalesce(nullif(left(p_ip, 64), ''), 'inconnue');
  numero bigint;
begin
  perform pg_advisory_xact_lock(hashtext('btp_essais_secours'));
  delete from private.essais_secours e where e.date < now() - interval '1 day';
  if (select count(*) from private.essais_secours e where not e.reussi and e.ip = adresse and e.date > now() - interval '15 minutes') >= 5
     or (select count(*) from private.essais_secours e where not e.reussi and e.date > now() - interval '1 hour') >= 30 then
    raise exception 'Trop d''essais. Réessayez dans 15 minutes.' using errcode = 'P0001';
  end if;
  insert into private.essais_secours (ip) values (adresse) returning id into numero;
  return query select numero, c.sel, c.empreinte, c.iterations from private.code_secours c;
end $$;

-- Code juste : l'essai ne compte plus comme une erreur
create or replace function public.secours_code_juste(p_essai bigint)
returns void language sql security definer set search_path = '' as $$
  update private.essais_secours set reussi = true where id = p_essai;
$$;

-- Mot de passe changé : plus de mot de passe temporaire, anciennes sessions fermées, trace au journal d'audit
create or replace function public.secours_termine(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from private.mdp_temporaires where user_id = p_user;
  update public.profils set doit_changer_mdp = false where user_id = p_user;
  delete from auth.sessions where user_id = p_user;
  insert into public.journal_audit (entreprise_code, user_id, identifiant, action, cible)
    select p.entreprise_code, p.user_id, p.identifiant, 'compte.mdp_oublie', p.identifiant from public.profils p where p.user_id = p_user;
end $$;

revoke execute on function public.secours_essai(text), public.secours_code_juste(bigint), public.secours_termine(uuid) from public, anon, authenticated;
grant execute on function public.secours_essai(text), public.secours_code_juste(bigint), public.secours_termine(uuid) to service_role;

-- ---------------------------------------------------------------------
-- RETRAIT AU LANCEMENT (après avoir supprimé la fonction serveur « mot-de-passe-oublie ») :
--   drop function if exists public.secours_essai(text), public.secours_code_juste(bigint), public.secours_termine(uuid);
--   drop table if exists private.code_secours, private.essais_secours;
-- ---------------------------------------------------------------------
