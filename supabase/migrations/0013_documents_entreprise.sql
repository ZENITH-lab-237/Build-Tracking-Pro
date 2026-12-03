-- =====================================================================
-- 0013 — Gestionnaire de fichiers de l'entreprise (version 0.17)
--
-- Espace « Documents » : dossiers et fichiers de l'entreprise (contrats, plans, PV, archives...).
--   - Table public.fichiers : un enregistrement par dossier ou fichier (nom, dossier parent, niveau d'accès).
--   - Stockage privé « documents » : <code entreprise>/<id du fichier> (le nom affiché est dans la table).
--
-- Niveaux d'accès (choisis à l'envoi, modifiables par les gestionnaires) :
--   'tous'      : tout le personnel de l'entreprise ;
--   'direction' : DG, DAF, comptable, secrétaire de direction, directeur technique, directeur des travaux ;
--   'finances'  : DG, DAF, comptable (documents financiers, contrats sensibles) ;
--   'chantier'  : les personnes qui voient le chantier choisi.
--
-- Droits :
--   - gérer (créer des dossiers, envoyer, renommer, déplacer, archiver) : DG, DAF, comptable, secrétaire,
--     directeur technique, directeur des travaux ;
--   - envoyer dans un dossier de CHANTIER : aussi le conducteur, le chef de chantier et le QHSE (pour leurs chantiers) ;
--   - supprimer définitivement : le DG seulement (les autres archivent) ;
--   - toujours : mêmes conditions que le reste du serveur (compte et entreprise actifs, double authentification).
-- Chaque création, modification et suppression est inscrite au journal d'audit.
-- =====================================================================

create table if not exists public.fichiers (
  id uuid primary key default gen_random_uuid(),
  entreprise_code text not null references public.entreprises(code) on delete cascade,
  parent_id uuid references public.fichiers(id) on delete cascade,   -- dossier parent (null = racine)
  est_dossier boolean not null default false,
  nom text not null check (char_length(nom) between 1 and 120 and nom !~ '[/\\]'),
  acces text not null default 'tous' check (acces in ('tous', 'direction', 'finances', 'chantier')),
  chantier_id text,
  taille bigint not null default 0 check (taille between 0 and 26214400),
  type_mime text,
  archive boolean not null default false,
  pret boolean not null default false,          -- contenu bien envoyé (sinon : envoi interrompu, masqué)
  cree_par uuid not null default auth.uid(),
  cree_par_nom text,
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now(),
  constraint fichiers_chantier check (acces <> 'chantier' or chantier_id is not null)
);
create index if not exists fichiers_parent_idx on public.fichiers (entreprise_code, parent_id);
alter table public.fichiers enable row level security;

/** Rôles qui gèrent les documents de l'entreprise */
create or replace function private.gere_documents()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux')
$$;

/** Le compte connecté peut-il LIRE un document de ce niveau d'accès ? */
create or replace function private.peut_lire_fichier(p_entreprise text, p_acces text, p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_entreprise = private.mon_entreprise() and case p_acces
    when 'tous' then private.mon_role() is not null
    when 'direction' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux')
    when 'finances' then private.mon_role() in ('dg', 'daf', 'comptable')
    when 'chantier' then private.voit_chantier(p_chantier)
    else false end
$$;

/** Le compte connecté peut-il ÉCRIRE (créer, renommer, déplacer, archiver) un document de ce niveau ? */
create or replace function private.peut_ecrire_fichier(p_entreprise text, p_acces text, p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_entreprise = private.mon_entreprise() and private.peut_lire_fichier(p_entreprise, p_acces, p_chantier) and (
    private.gere_documents()
    or (p_acces = 'chantier' and private.mon_role() in ('conducteur', 'chef_chantier', 'qhse') and private.voit_chantier(p_chantier)))
$$;

create policy "fichiers : lecture selon le niveau d'accès" on public.fichiers
  for select to authenticated using ((select private.peut_lire_fichier(entreprise_code, acces, chantier_id)));
create policy "fichiers : création" on public.fichiers
  for insert to authenticated with check ((select private.peut_ecrire_fichier(entreprise_code, acces, chantier_id)) and cree_par = (select auth.uid()));
create policy "fichiers : modification" on public.fichiers
  for update to authenticated using ((select private.peut_ecrire_fichier(entreprise_code, acces, chantier_id)))
  with check ((select private.peut_ecrire_fichier(entreprise_code, acces, chantier_id)));
create policy "fichiers : suppression définitive par le DG" on public.fichiers
  for delete to authenticated using (entreprise_code = (select private.mon_entreprise()) and (select private.mon_role()) = 'dg');

/** Contrôles qu'une règle d'accès ne peut pas faire : entreprise et auteur figés, parent = dossier de la même entreprise */
create or replace function private.verifier_fichier()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.entreprise_code <> old.entreprise_code or new.cree_par <> old.cree_par or new.est_dossier <> old.est_dossier then
      raise exception 'Entreprise, auteur et type d''un document ne se modifient pas' using errcode = '42501';
    end if;
    new.modifie_le := now();
  end if;
  if new.parent_id is not null and not exists (
      select 1 from public.fichiers p where p.id = new.parent_id and p.est_dossier and p.entreprise_code = new.entreprise_code) then
    raise exception 'Dossier parent introuvable' using errcode = '23503';
  end if;
  if new.parent_id = new.id then raise exception 'Un dossier ne peut pas se contenir lui-même' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists verifier_fichier on public.fichiers;
create trigger verifier_fichier before insert or update on public.fichiers for each row execute function private.verifier_fichier();
drop trigger if exists audit_fichiers on public.fichiers;
create trigger audit_fichiers after insert or update or delete on public.fichiers for each row execute function private.auditer();

-- ---------- Stockage privé des documents : <entreprise>/<id du fichier> ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 26214400, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet',
  'text/plain', 'text/csv', 'image/jpeg', 'image/png', 'image/webp', 'application/zip',
  'image/vnd.dwg', 'application/acad', 'application/dxf', 'application/octet-stream'])
on conflict (id) do nothing;

/** Fichier lisible / modifiable d'après son enregistrement dans public.fichiers */
create or replace function private.fichier_lisible(p_nom text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fichiers f
    where f.entreprise_code || '/' || f.id::text = p_nom and not f.est_dossier
      and private.peut_lire_fichier(f.entreprise_code, f.acces, f.chantier_id))
$$;
create or replace function private.fichier_ecrivable(p_nom text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fichiers f
    where f.entreprise_code || '/' || f.id::text = p_nom and not f.est_dossier
      and private.peut_ecrire_fichier(f.entreprise_code, f.acces, f.chantier_id))
$$;

create policy "documents : lecture selon le niveau d'accès" on storage.objects
  for select to authenticated using (bucket_id = 'documents' and private.fichier_lisible(name));
-- Envoi : l'enregistrement du fichier est créé AVANT le contenu, avec les mêmes droits
create policy "documents : envoi" on storage.objects
  for insert to authenticated with check (bucket_id = 'documents' and private.fichier_ecrivable(name));
create policy "documents : suppression par le DG" on storage.objects
  for delete to authenticated using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select private.mon_entreprise())
    and (select private.mon_role()) = 'dg');
