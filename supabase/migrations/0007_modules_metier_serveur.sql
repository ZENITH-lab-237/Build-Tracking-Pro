-- =====================================================================
-- Build Tracking Pro — migration 0007 (version 0.9) : les modules métier sur le SERVEUR
-- (audit A2, « Phase 1 ») : chantiers, budget, dépenses, articles, stocks, achats, rapports,
-- signalements, profil de l'entreprise.
--
--   - Une table « documents » : un document de l'application = une ligne (contenu en JSON).
--   - LECTURE : règles RLS par entreprise, par chantier et par rôle (comme js/auth.js).
--   - ÉCRITURE : uniquement par la fonction « enregistrer_document », qui vérifie les droits
--     ET les règles métier (seuils de validation des achats, circuit demande → validation →
--     commande → réception, suppression du budget réservée au DG...). Un écran caché ou un
--     téléphone modifié ne suffit donc plus.
--   - Chaque modification est inscrite au journal d'audit (avant / après).
--   - Conflits (deux téléphones modifient la même chose hors ligne) : la dernière modification
--     reçue est gardée, l'ancienne version reste dans le journal d'audit, et le téléphone est prévenu.
-- =====================================================================

create table if not exists public.documents (
  entreprise_code text not null references public.entreprises(code) on delete cascade,
  collection text not null check (collection in ('parametres', 'chantiers', 'marges', 'lignesBudget', 'depenses', 'articles',
                                                 'mouvementsStock', 'demandesAchat', 'rapports', 'signalements')),
  id text not null check (id ~ '^[A-Za-z0-9_:-]{1,80}$'),
  chantier_id text,            -- tiré du document (règles d'accès par chantier)
  donnees jsonb not null,
  version int not null default 1,
  supprime boolean not null default false,
  modifie_le timestamptz not null default clock_timestamp(),
  modifie_par uuid references auth.users(id) on delete set null,
  primary key (entreprise_code, collection, id)
);
create index if not exists documents_synchro_idx on public.documents (entreprise_code, modifie_le);
alter table public.documents enable row level security;
alter publication supabase_realtime add table public.documents;

-- ---------------------------------------------------------------------
-- Rôles (mêmes listes que DROITS dans js/auth.js)
-- ---------------------------------------------------------------------
create or replace function private.mon_role()
returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.profils p where p.user_id = (select auth.uid()) and p.actif and private.aal_suffisant()
$$;

/** Le compte connecté voit-il ce chantier ? (rôles qui voient tout, ou membre de l'équipe) */
create or replace function private.voit_chantier(p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profils p where p.user_id = (select auth.uid()) and p.actif
                 and (p.role in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'responsable_achats', 'qhse')
                      or p_chantier = any (p.chantiers)))
$$;

/** Droit de LECTURE d'une ligne de la table documents */
create or replace function private.peut_lire_document(p_entreprise text, p_collection text, p_id text, p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_entreprise = private.mon_entreprise() and case p_collection
    when 'parametres' then true
    when 'articles' then true
    when 'chantiers' then private.voit_chantier(p_id)
    when 'marges' then private.mon_role() in ('dg', 'daf', 'comptable')
    when 'lignesBudget' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                    'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'depenses' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'demandesAchat' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                     'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'mouvementsStock' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                       'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'rapports' then private.voit_chantier(p_chantier)
    when 'signalements' then private.voit_chantier(p_chantier)
    else false end
$$;

create policy "documents : lecture selon entreprise, chantier et rôle" on public.documents
  for select to authenticated using ((select private.peut_lire_document(entreprise_code, collection, id, chantier_id)));
-- Aucune règle d'écriture : tout passe par enregistrer_document()

/** Seuil de validation d'un achat par rôle (FCFA), comme SEUILS_VALIDATION dans js/auth.js */
create or replace function private.seuil_validation(p_role text)
returns numeric language sql immutable as $$
  select case p_role when 'conducteur' then 500000 when 'directeur_travaux' then 2000000 when 'directeur_technique' then 5000000
                     when 'daf' then 1e15 when 'dg' then 1e15 else 0 end
$$;

/**
 * Droit d'ÉCRITURE et règles métier. Renvoie '' si c'est permis, sinon la raison (en français).
 *   ancien : document actuel sur le serveur (null s'il n'existe pas)
 *   nouveau : document envoyé par le téléphone
 */
create or replace function private.refus_ecriture(p_collection text, p_id text, ancien jsonb, nouveau jsonb, p_supprime boolean)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  r text := private.mon_role();
  ch text := coalesce(nouveau->>'chantierId', ancien->>'chantierId');
  s_avant text := ancien->>'statut';
  s_apres text := nouveau->>'statut';
  montant numeric;
begin
  if r is null then return 'Compte inactif ou double authentification non faite'; end if;
  -- Le chantier du document doit être visible (sauf collections de toute l'entreprise)
  if p_collection not in ('parametres', 'articles', 'chantiers') and (ch is null or not private.voit_chantier(ch)) then
    return 'Chantier non accessible';
  end if;

  case p_collection
  when 'parametres' then
    if r <> 'developpeur' then return 'Profil de l''entreprise : réservé à la maintenance'; end if;
  when 'chantiers' then
    if ancien is null then
      if r not in ('dg', 'directeur_technique') then return 'Création de chantier réservée au DG et au directeur technique'; end if;
    elsif p_supprime then
      if r <> 'dg' then return 'Suppression de chantier réservée au DG'; end if;
    elsif r not in ('dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier') or not private.voit_chantier(p_id) then
      return 'Modification du chantier non autorisée';
    end if;
  when 'marges' then
    if r not in ('dg', 'daf', 'comptable') then return 'Marges : réservées à la direction et à la comptabilité'; end if;
  when 'lignesBudget' then
    if p_supprime then
      if r <> 'dg' then return 'Suppression d''une ligne de budget réservée au DG'; end if;
    elsif r not in ('dg', 'directeur_technique', 'directeur_travaux', 'conducteur') then return 'Modification du budget non autorisée';
    end if;
  when 'depenses' then
    -- Saisie directe, ou dépense automatique créée par une réception de commande
    if not (r in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_materiel')
            or (r in ('magasinier', 'chef_chantier', 'responsable_achats') and nouveau ? 'demandeAchatId')) then
      return 'Saisie de dépense non autorisée';
    end if;
    if p_supprime and r not in ('dg', 'daf', 'comptable') then return 'Suppression de dépense non autorisée'; end if;
  when 'articles' then
    if r not in ('responsable_achats', 'magasinier', 'dg') then return 'Catalogue des articles non modifiable avec ce rôle'; end if;
  when 'mouvementsStock' then
    if not (r in ('magasinier', 'chef_chantier', 'responsable_materiel') or (r in ('magasinier', 'chef_chantier', 'responsable_achats') and nouveau ? 'demandeAchatId')) then
      return 'Mouvement de stock non autorisé';
    end if;
    if p_supprime then return 'Un mouvement de stock ne se supprime pas (faire un mouvement inverse)'; end if;
  when 'demandesAchat' then
    if p_supprime then return 'Une demande d''achat ne se supprime pas (la refuser)'; end if;
    montant := coalesce((nouveau->>'quantite')::numeric, 0) * coalesce((nouveau->>'prixUnitaireEstime')::numeric, 0);
    if ancien is null then
      if s_apres is distinct from 'en_attente' then return 'Une nouvelle demande doit être « en attente »'; end if;
      if r not in ('conducteur', 'chef_chantier', 'magasinier', 'responsable_achats', 'responsable_materiel', 'directeur_travaux', 'directeur_technique') then
        return 'Création de demande d''achat non autorisée';
      end if;
    elsif s_avant is distinct from s_apres then
      -- Circuit : en_attente -> validee | refusee ; validee -> commandee ; commandee -> livree
      if s_avant = 'en_attente' and s_apres in ('validee', 'refusee') then
        if r not in ('dg', 'daf', 'directeur_technique', 'directeur_travaux', 'conducteur') then return 'Validation réservée aux valideurs'; end if;
        if s_apres = 'validee' and montant > private.seuil_validation(r) then
          return 'Montant au-dessus de votre seuil de validation : la décision remonte au niveau supérieur';
        end if;
      elsif s_avant = 'validee' and s_apres = 'commandee' then
        if r not in ('responsable_achats', 'magasinier', 'dg') then return 'Passage de commande non autorisé'; end if;
      elsif s_avant = 'commandee' and s_apres = 'livree' then
        if r not in ('magasinier', 'chef_chantier', 'responsable_achats') then return 'Réception non autorisée'; end if;
      else
        return format('Changement de statut impossible : %s → %s', s_avant, s_apres);
      end if;
    else
      -- Même statut : quantités et montants figés après validation
      if s_avant <> 'en_attente' and (nouveau->'quantite' is distinct from ancien->'quantite' or nouveau->'prixUnitaireEstime' is distinct from ancien->'prixUnitaireEstime') then
        return 'Demande déjà validée : quantité et prix ne se modifient plus';
      end if;
    end if;
  when 'rapports' then
    if r not in ('chef_chantier', 'conducteur', 'directeur_travaux', 'qhse') then return 'Rapport journalier non autorisé avec ce rôle'; end if;
    if p_supprime then return 'Un rapport journalier ne se supprime pas'; end if;
  when 'signalements' then
    if ancien is null then
      if r not in ('equipe', 'chef_chantier', 'conducteur', 'magasinier', 'responsable_materiel', 'qhse', 'directeur_travaux') then return 'Signalement non autorisé'; end if;
    elsif r not in ('dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse') then
      return 'Traitement du signalement non autorisé';
    end if;
  else
    return 'Type de document inconnu';
  end case;
  return '';
end $$;

/**
 * Enregistre un document envoyé par un téléphone (création, modification ou suppression).
 *   p_version_base : version que le téléphone avait reçue (0 = nouveau) -> détection des conflits
 *   p_import       : première copie des données d'un téléphone vers le serveur (DG uniquement,
 *                    seulement pour des documents qui n'existent pas encore sur le serveur)
 * Renvoie { version, conflit } ; lève une erreur 42501 avec la raison si c'est interdit.
 */
create or replace function public.enregistrer_document(p_collection text, p_id text, p_donnees jsonb, p_version_base int default 0,
                                                       p_supprime boolean default false, p_import boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ent text := private.mon_entreprise();
  actuel public.documents;
  raison text;
  propre jsonb := coalesce(p_donnees, '{}'::jsonb) - '_version';
begin
  if ent is null then raise exception 'Compte inactif ou double authentification non faite' using errcode = '42501'; end if;
  if pg_column_size(propre) > 4000000 then raise exception 'Document trop volumineux' using errcode = '22023'; end if;
  select * into actuel from public.documents where entreprise_code = ent and collection = p_collection and id = p_id for update;

  if p_import and actuel.id is null and private.mon_role() = 'dg' then
    raison := ''; -- migration des données déjà saisies sur le téléphone du DG
  else
    raison := private.refus_ecriture(p_collection, p_id, case when actuel.id is not null then actuel.donnees end, propre, p_supprime);
  end if;
  if raison <> '' then raise exception '%', raison using errcode = '42501'; end if;

  insert into public.documents (entreprise_code, collection, id, chantier_id, donnees, version, supprime, modifie_le, modifie_par)
  values (ent, p_collection, p_id, coalesce(propre->>'chantierId', case when p_collection = 'chantiers' then p_id end),
          propre, 1, p_supprime, clock_timestamp(), (select auth.uid()))
  on conflict (entreprise_code, collection, id) do update
    set donnees = case when p_supprime then public.documents.donnees else excluded.donnees end,
        chantier_id = case when p_supprime then public.documents.chantier_id else excluded.chantier_id end, version = public.documents.version + 1, supprime = p_supprime,
        modifie_le = clock_timestamp(), modifie_par = excluded.modifie_par;

  return jsonb_build_object('version', coalesce(actuel.version, 0) + 1,
                            'conflit', actuel.id is not null and coalesce(p_version_base, 0) < actuel.version);
end $$;

revoke execute on function public.enregistrer_document(text, text, jsonb, int, boolean, boolean) from public, anon;
grant execute on function public.enregistrer_document(text, text, jsonb, int, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Journal d'audit des documents (avant / après). Les photos ne sont pas recopiées dans le journal
-- (trop volumineuses) : on note seulement leur nombre.
-- ---------------------------------------------------------------------
create or replace function private.auditer_document()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  sans_photos_avant jsonb := case when tg_op = 'UPDATE' then old.donnees - 'photos' || jsonb_build_object('nbPhotos', jsonb_array_length(coalesce(old.donnees->'photos', '[]'))) end;
  sans_photos_apres jsonb := new.donnees - 'photos' || jsonb_build_object('nbPhotos', jsonb_array_length(coalesce(new.donnees->'photos', '[]')));
begin
  insert into public.journal_audit (entreprise_code, user_id, identifiant, action, cible, avant, apres)
  select new.entreprise_code, new.modifie_par, (select identifiant from public.profils where user_id = new.modifie_par),
         new.collection || case when new.supprime then '.suppression' when tg_op = 'INSERT' then '.creation' else '.modification' end,
         new.id, sans_photos_avant, case when new.supprime then null else sans_photos_apres end;
  return new;
end $$;
drop trigger if exists audit_documents on public.documents;
create trigger audit_documents after insert or update on public.documents for each row execute function private.auditer_document();

-- ---------------------------------------------------------------------
-- A12. Groupes de chantier de la messagerie : les noms et la liste des chantiers viennent
--      maintenant de la table du serveur (plus du téléphone, qui pouvait inventer des groupes).
--      Le paramètre reçu est ignoré (gardé pour les anciennes versions de l'application).
-- ---------------------------------------------------------------------
create or replace function public.assurer_groupes(p_chantiers jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare ent text := private.mon_entreprise(); ch record; membres uuid[]; mere text; nb_filiales int;
begin
  if ent is null or private.est_concepteur() then return; end if;
  for ch in select d.id, d.donnees->>'nom' as nom from public.documents d
            where d.entreprise_code = ent and d.collection = 'chantiers' and not d.supprime and coalesce(d.donnees->>'statut', '') <> 'termine' loop
    select coalesce(array_agg(user_id), '{}') into membres from public.profils
      where entreprise_code = ent and actif and (ch.id = any (chantiers) or role in ('directeur_travaux', 'directeur_technique', 'qhse'));
    insert into public.conversations (id, entreprise_code, type, nom, sous_titre, chantier_id, participants)
    values ('grp_' || ent || '_' || ch.id, ent, 'groupe', left(coalesce(ch.nom, 'Chantier'), 120), 'Groupe du chantier', ch.id, membres)
    on conflict (id) do update set participants = excluded.participants, nom = excluded.nom;
  end loop;
  select coalesce(array_agg(user_id), '{}') into membres from public.profils
    where entreprise_code = ent and actif and role in ('dg', 'daf', 'directeur_technique', 'directeur_travaux', 'comptable', 'secretaire');
  insert into public.conversations (id, entreprise_code, type, nom, sous_titre, participants)
  values ('grp_' || ent || '_direction', ent, 'groupe', 'Direction', 'Comité de direction', membres)
  on conflict (id) do update set participants = excluded.participants;

  select coalesce(e.parent_code, e.code) into mere from public.entreprises e where e.code = ent;
  select count(*) into nb_filiales from public.entreprises where parent_code = mere and actif;
  if nb_filiales > 0 then
    select coalesce(array_agg(p.user_id), '{}') into membres from public.profils p
      join public.entreprises e on e.code = p.entreprise_code
      where p.actif and e.actif and (e.code = mere or e.parent_code = mere) and p.role in ('dg', 'daf', 'directeur_technique');
    insert into public.conversations (id, entreprise_code, type, nom, sous_titre, participants)
    values ('grp_groupe_' || mere, mere, 'groupe', 'Direction du groupe', 'Maison mère et filiales', membres)
    on conflict (id) do update set participants = excluded.participants;
  end if;
end $$;

/** Nombre de documents de l'entreprise sur le serveur (pour savoir s'il faut y copier les données du téléphone du DG) */
create or replace function public.nombre_documents()
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.documents where entreprise_code = private.mon_entreprise()
$$;
revoke execute on function public.nombre_documents() from public, anon;
grant execute on function public.nombre_documents() to authenticated;

-- ---------------------------------------------------------------------
-- Alerte (P1) : connexion d'un concepteur depuis un appareil jamais vu -> « nouvel_appareil »
-- (appliquée en production sous le nom alerte_nouvel_appareil)
-- ---------------------------------------------------------------------
create or replace function public.noter_connexion_concepteur(p_appareil text)
returns void language plpgsql security definer set search_path = '' as $$
declare a text := left(coalesce(p_appareil, ''), 200); deja boolean;
begin
  if not private.est_concepteur() then raise exception 'Réservé aux concepteurs' using errcode = '42501'; end if;
  select exists (select 1 from public.journal_securite j where j.user_id = (select auth.uid()) and j.evenement in ('connexion', 'nouvel_appareil') and j.appareil = a) into deja;
  insert into public.journal_securite (user_id, identifiant, evenement, detail, appareil)
  select p.user_id, p.identifiant, case when deja then 'connexion' else 'nouvel_appareil' end,
         case when deja then 'Connexion avec double authentification' else 'Première connexion depuis cet appareil : vérifiez que c''est bien vous' end, a
  from public.profils p where p.user_id = (select auth.uid());
end $$;
