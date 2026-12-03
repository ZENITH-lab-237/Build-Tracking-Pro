-- =====================================================================
-- 0012 — Version 0.15 : droits du magasinier, étapes de construction, profil en temps réel
--
-- 1. Le magasinier ne voit plus le budget ni les dépenses des chantiers (il garde le stock et les achats ;
--    la réception d'une commande crée toujours la dépense correspondante, qu'il ne voit pas).
-- 2. Nouvelle collection « etapes » : étapes de construction d'un chantier (nom, ordre, poids, dates,
--    avancement). L'avancement du chantier est la moyenne des étapes pondérée par leur poids.
-- 3. Les profils sont diffusés en temps réel : le téléphone d'une personne apprend tout de suite que la
--    direction a changé ses chantiers ou son rôle (chacun ne reçoit que SON profil : règles RLS).
-- =====================================================================

alter table public.documents drop constraint if exists documents_collection_check;
alter table public.documents add constraint documents_collection_check check (collection in ('parametres', 'chantiers',
  'marges', 'lignesBudget', 'depenses', 'articles', 'mouvementsStock', 'demandesAchat', 'rapports', 'signalements', 'etapes'));

create or replace function private.peut_lire_document(p_entreprise text, p_collection text, p_id text, p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_entreprise = private.mon_entreprise() and case p_collection
    when 'parametres' then true
    when 'articles' then true
    when 'chantiers' then private.voit_chantier(p_id)
    when 'marges' then private.mon_role() in ('dg', 'daf', 'comptable')
    -- v0.15 : le magasinier ne voit plus le budget ni les dépenses
    when 'lignesBudget' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                    'chef_chantier', 'responsable_achats', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'depenses' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                'chef_chantier', 'responsable_achats', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'demandesAchat' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                     'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'mouvementsStock' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                       'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'rapports' then private.voit_chantier(p_chantier)
    -- v0.15 : étapes de construction, visibles par toute l'équipe du chantier
    when 'etapes' then private.voit_chantier(p_chantier)
    when 'signalements' then private.voit_chantier(p_chantier)
    else false end
$$;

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
  when 'etapes' then
    -- v0.15 : planification (créer, renommer, pondérer, supprimer) : DG, directeurs, conducteur ;
    -- avancement d'une étape : aussi le chef de chantier (mêmes rôles que l'avancement du chantier)
    if ancien is null or p_supprime or nouveau->'poids' is distinct from ancien->'poids' or nouveau->'nom' is distinct from ancien->'nom' then
      if r not in ('dg', 'directeur_technique', 'directeur_travaux', 'conducteur') then return 'Planification des étapes non autorisée avec ce rôle'; end if;
    elsif r not in ('dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier') then
      return 'Avancement des étapes non autorisé avec ce rôle';
    end if;
    if coalesce((nouveau->>'avancement')::numeric, 0) not between 0 and 100 or coalesce((nouveau->>'poids')::numeric, 0) not between 0 and 100 then
      return 'Avancement et poids d''une étape : entre 0 et 100';
    end if;
  else
    return 'Type de document inconnu';
  end case;
  return '';
end $$;

do $$ begin
  alter publication supabase_realtime add table public.profils;
exception when duplicate_object then null; end $$;
