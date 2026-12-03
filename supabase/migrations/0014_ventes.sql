-- =====================================================================
-- 0014 — Module Ventes intégré (version 0.18)
--
-- Vente des produits de l'entreprise (poteaux en béton, buses, pavés, parpaings...), avec les MÊMES
-- identifiants que le reste de l'application et un accès réservé aux personnes compétentes.
--
-- Circuit : devis → commande → bon de livraison (sortie du stock de produits finis) → facture
--           (TVA, numéro chronologique sans trou) → encaissements (espèces, virement, Mobile Money...).
--
-- Nouveaux rôles : « commercial » et « responsable_production ».
-- Nouvelles collections de la table documents (toutes à l'échelle de l'entreprise, sans chantier) :
--   produits            catalogue des produits finis (SANS prix : le magasin le lit)
--   tarifs              prix de vente HT par produit + réglages des ventes (id 'reglages' : taux de TVA...)
--   clients             fichier clients (nom, téléphone, NIU, RCCM...)
--   ventes              devis / commandes / factures (lignes, remise, TVA, totaux)
--   livraisons          bons de livraison (SANS prix : le magasinier livre sans voir les montants)
--   mouvementsProduits  production (entrées), sorties sur livraison, ajustements d'inventaire
--   encaissements       paiements reçus sur une facture
--
-- Lecture :
--   ventes, tarifs, clients, encaissements          : DG, DAF, comptable, commercial
--   produits, livraisons, mouvementsProduits        : les mêmes + magasinier + responsable de production
-- Écriture (règles détaillées dans refus_ecriture) :
--   devis, commandes, factures, clients, tarifs, bons de livraison : DG, commercial
--   encaissements : DG, DAF, comptable          réglages des ventes : DG
--   production : DG, magasinier, responsable de production
--   livraison effectuée : DG, magasinier, responsable de production
--   ajustement d'inventaire : DG, responsable de production
-- Numéros (DEV-2026-0001, CMD-..., BL-..., FAC-...) : attribués par le serveur (fonction numeroter_vente),
-- chronologiques et sans trou ; une facture émise ne se modifie plus et ne s'annule pas (avoir à faire).
-- =====================================================================

-- ---------- 1. Rôles : niveau hiérarchique pour la messagerie ----------
create or replace function private.niveau_role(r text) returns int
language sql immutable set search_path = '' as $$
  select case r
    when 'dg' then 1
    when 'daf' then 2 when 'directeur_technique' then 2 when 'secretaire' then 2
    when 'directeur_travaux' then 3 when 'comptable' then 3 when 'responsable_achats' then 3
    when 'qhse' then 3 when 'responsable_materiel' then 3
    when 'commercial' then 3 when 'responsable_production' then 3
    when 'conducteur' then 4
    when 'chef_chantier' then 5 when 'magasinier' then 5
    when 'equipe' then 6
    when 'developpeur' then 0
    else 6 end
$$;

-- ---------- 2. Numérotation des pièces de vente ----------
create table if not exists public.numeros_ventes (
  entreprise_code text not null references public.entreprises(code) on delete cascade,
  type text not null check (type in ('devis', 'commande', 'livraison', 'facture')),
  annee int not null,
  rang int not null check (rang > 0),
  numero text not null,
  piece_id text not null,
  attribue_le timestamptz not null default now(),
  attribue_par uuid default auth.uid(),
  primary key (entreprise_code, type, annee, rang),
  unique (entreprise_code, type, piece_id)
);
alter table public.numeros_ventes enable row level security;
create policy "numeros_ventes : lecture ventes" on public.numeros_ventes for select to authenticated
  using (entreprise_code = (select private.mon_entreprise()) and (select private.mon_role()) in ('dg', 'daf', 'comptable', 'commercial'));
-- Aucune écriture directe : seulement par numeroter_vente()

/**
 * Attribue (ou redonne, si déjà attribué) le numéro d'une pièce de vente : DEV / CMD / BL / FAC-AAAA-0001.
 * Chronologique et sans trou, par entreprise, type et année. Réservé au DG et au commercial.
 */
create or replace function public.numeroter_vente(p_type text, p_piece text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  ent text := private.mon_entreprise();
  r text := private.mon_role();
  existant text;
  an int := extract(year from now() at time zone 'Africa/Douala')::int;
  suivant int;
  prefixe text := case p_type when 'devis' then 'DEV' when 'commande' then 'CMD' when 'livraison' then 'BL' when 'facture' then 'FAC' end;
begin
  if ent is null or r not in ('dg', 'commercial') then raise exception 'Numérotation des ventes non autorisée' using errcode = '42501'; end if;
  if prefixe is null or p_piece !~ '^[A-Za-z0-9_:-]{1,80}$' then raise exception 'Pièce invalide' using errcode = '22023'; end if;
  select numero into existant from public.numeros_ventes where entreprise_code = ent and type = p_type and piece_id = p_piece;
  if existant is not null then return existant; end if;
  -- Verrou par entreprise et type : deux numéros ne peuvent pas être tirés en même temps
  perform pg_advisory_xact_lock(hashtext(ent || ':' || p_type));
  select coalesce(max(rang), 0) + 1 into suivant from public.numeros_ventes where entreprise_code = ent and type = p_type and annee = an;
  insert into public.numeros_ventes (entreprise_code, type, annee, rang, numero, piece_id)
  values (ent, p_type, an, suivant, format('%s-%s-%s', prefixe, an, lpad(suivant::text, 4, '0')), p_piece)
  returning numero into existant;
  return existant;
end $$;
revoke execute on function public.numeroter_vente(text, text) from public, anon;
grant execute on function public.numeroter_vente(text, text) to authenticated;

-- ---------- 3. Collections autorisées ----------
alter table public.documents drop constraint if exists documents_collection_check;
alter table public.documents add constraint documents_collection_check check (collection in ('parametres', 'chantiers',
  'marges', 'lignesBudget', 'depenses', 'articles', 'mouvementsStock', 'demandesAchat', 'rapports', 'signalements', 'etapes',
  'produits', 'tarifs', 'clients', 'ventes', 'livraisons', 'mouvementsProduits', 'encaissements'));

-- ---------- 4. Lecture ----------
create or replace function private.peut_lire_document(p_entreprise text, p_collection text, p_id text, p_chantier text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_entreprise = private.mon_entreprise() and case p_collection
    when 'parametres' then true
    when 'articles' then true
    when 'chantiers' then private.voit_chantier(p_id)
    when 'marges' then private.mon_role() in ('dg', 'daf', 'comptable')
    when 'lignesBudget' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                    'chef_chantier', 'responsable_achats', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'depenses' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                'chef_chantier', 'responsable_achats', 'responsable_materiel') and private.voit_chantier(p_chantier)
    when 'demandesAchat' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                     'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'mouvementsStock' then private.mon_role() in ('dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
                                                       'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse') and private.voit_chantier(p_chantier)
    when 'rapports' then private.voit_chantier(p_chantier)
    when 'etapes' then private.voit_chantier(p_chantier)
    when 'signalements' then private.voit_chantier(p_chantier)
    -- v0.18 : ventes. Les montants (ventes, tarifs, encaissements) et le fichier clients : direction financière et commercial
    when 'ventes' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial')
    when 'tarifs' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial')
    when 'clients' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial')
    when 'encaissements' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial')
    -- Produits, bons de livraison et mouvements : sans aucun prix, lisibles aussi par le magasin et la production
    when 'produits' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial', 'magasinier', 'responsable_production')
    when 'livraisons' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial', 'magasinier', 'responsable_production')
    when 'mouvementsProduits' then private.mon_role() in ('dg', 'daf', 'comptable', 'commercial', 'magasinier', 'responsable_production')
    else false end
$$;

-- ---------- 5. Règles d'écriture des ventes (appelées par refus_ecriture) ----------
/** Total d'une ligne de vente : quantité × prix HT */
create or replace function private.total_lignes(p_lignes jsonb)
returns numeric language sql immutable set search_path = '' as $$
  select coalesce(sum(coalesce((l->>'quantite')::numeric, 0) * coalesce((l->>'prixHT')::numeric, 0)), 0)
  from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l
$$;

/** Le numéro porté par la pièce a-t-il bien été attribué par le serveur à cette pièce ? */
create or replace function private.numero_attribue(p_type text, p_piece text, p_numero text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_numero is null or exists (select 1 from public.numeros_ventes n where n.entreprise_code = private.mon_entreprise()
    and n.type = p_type and n.piece_id = p_piece and n.numero = p_numero)
$$;

/** Document de vente (non supprimé) de l'entreprise connectée */
create or replace function private.doc_vente(p_collection text, p_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select donnees from public.documents where entreprise_code = private.mon_entreprise() and collection = p_collection and id = p_id and not supprime
$$;

create or replace function private.refus_vente(p_collection text, p_id text, ancien jsonb, nouveau jsonb, p_supprime boolean)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  r text := private.mon_role();
  s_avant text := ancien->>'statut';
  s_apres text := nouveau->>'statut';
  ht numeric; tva numeric; vente jsonb; deja numeric; total numeric; liv jsonb;
begin
  case p_collection
  when 'produits' then
    if r not in ('dg', 'commercial', 'responsable_production') then return 'Catalogue des produits non modifiable avec ce rôle'; end if;
    if p_supprime then return 'Un produit ne se supprime pas (le désactiver)'; end if;
    if nouveau ? 'prixHT' then return 'Le prix d''un produit se saisit dans les tarifs (réservés aux ventes)'; end if;
  when 'tarifs' then
    if p_id = 'reglages' then
      if r <> 'dg' then return 'Réglages des ventes réservés au DG'; end if;
      if coalesce((nouveau->>'tauxTVA')::numeric, -1) not between 0 and 50 then return 'Taux de TVA invalide'; end if;
    elsif r not in ('dg', 'commercial') then return 'Tarifs réservés au DG et au commercial';
    elsif coalesce((nouveau->>'prixHT')::numeric, -1) < 0 then return 'Prix invalide';
    end if;
  when 'clients' then
    if p_supprime then
      if r <> 'dg' then return 'Suppression d''un client réservée au DG'; end if;
    elsif r not in ('dg', 'commercial') then return 'Fichier clients non modifiable avec ce rôle';
    end if;
  when 'ventes' then
    if r not in ('dg', 'commercial') then return 'Devis, commandes et factures : réservés au DG et au commercial'; end if;
    if p_supprime then return 'Une vente ne se supprime pas (l''annuler)'; end if;
    if not private.numero_attribue('devis', p_id, nouveau->>'numeroDevis') or not private.numero_attribue('commande', p_id, nouveau->>'numeroCommande')
       or not private.numero_attribue('facture', p_id, nouveau->>'numeroFacture') then
      return 'Numéro de pièce non attribué par le serveur';
    end if;
    -- Une facture émise est figée (montants, client, lignes, numéro)
    if s_avant = 'facturee' then
      if (nouveau - 'statut' - 'modifieLe' - 'modifiePar' - '_version' - 'commentaire') is distinct from (ancien - 'statut' - 'modifieLe' - 'modifiePar' - '_version' - 'commentaire')
         or s_apres <> 'facturee' then
        return 'Facture émise : elle ne se modifie plus et ne s''annule pas (faire un avoir)';
      end if;
      return '';
    end if;
    -- Circuit : devis → commande | annulee ; commande → facturee | annulee ; annulee : définitif
    if ancien is null then
      if s_apres not in ('devis', 'commande') then return 'Une nouvelle vente est un devis ou une commande'; end if;
    elsif s_avant = 'annulee' then return 'Vente annulée : plus de modification';
    elsif s_avant is distinct from s_apres and not ((s_avant = 'devis' and s_apres in ('commande', 'annulee'))
                                                 or (s_avant = 'commande' and s_apres in ('facturee', 'annulee'))) then
      return format('Changement de statut impossible : %s → %s', s_avant, s_apres);
    end if;
    if s_apres = 'facturee' and (nouveau->>'numeroFacture') is null then return 'Une facture doit porter son numéro'; end if;
    if s_apres = 'commande' and (nouveau->>'numeroCommande') is null then return 'Une commande doit porter son numéro'; end if;
    if s_apres = 'devis' and (nouveau->>'numeroDevis') is null then return 'Un devis doit porter son numéro'; end if;
    -- Totaux cohérents avec les lignes (à 1 FCFA près) : remise en %, puis TVA
    if coalesce((nouveau->>'remise')::numeric, 0) not between 0 and 100 or coalesce((nouveau->>'tauxTVA')::numeric, -1) not between 0 and 50 then
      return 'Remise ou taux de TVA invalide';
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(nouveau->'lignes', '[]')) l
               where coalesce((l->>'quantite')::numeric, 0) <= 0 or coalesce((l->>'prixHT')::numeric, -1) < 0) then
      return 'Ligne de vente invalide (quantité ou prix)';
    end if;
    ht := round(private.total_lignes(nouveau->'lignes') * (1 - coalesce((nouveau->>'remise')::numeric, 0) / 100));
    tva := round(ht * (nouveau->>'tauxTVA')::numeric / 100);
    if abs(ht - coalesce((nouveau->>'totalHT')::numeric, -1)) > 1 or abs(tva - coalesce((nouveau->>'montantTVA')::numeric, -1)) > 1
       or abs(ht + tva - coalesce((nouveau->>'totalTTC')::numeric, -1)) > 1 then
      return 'Totaux de la vente incohérents avec les lignes';
    end if;
  when 'livraisons' then
    if p_supprime then return 'Un bon de livraison ne se supprime pas (l''annuler)'; end if;
    if exists (select 1 from jsonb_array_elements(coalesce(nouveau->'lignes', '[]')) l where l ? 'prixHT') or nouveau ? 'totalTTC' then
      return 'Un bon de livraison ne porte aucun prix';
    end if;
    if ancien is null then
      if r not in ('dg', 'commercial') then return 'Préparation des livraisons réservée au DG et au commercial'; end if;
      if s_apres is distinct from 'a_livrer' then return 'Un nouveau bon de livraison est « à livrer »'; end if;
      if not private.numero_attribue('livraison', p_id, nouveau->>'numero') or nouveau->>'numero' is null then return 'Numéro de bon de livraison non attribué'; end if;
      vente := private.doc_vente('ventes', nouveau->>'venteId');
      if vente is null or vente->>'statut' not in ('commande', 'facturee') then return 'Livraison possible seulement pour une commande confirmée'; end if;
      -- Pas plus que commandé, produit par produit (en comptant les bons déjà faits)
      if exists (
        select 1 from jsonb_array_elements(nouveau->'lignes') l
        where (l->>'quantite')::numeric <= 0
           or (l->>'quantite')::numeric + coalesce((select sum((x->>'quantite')::numeric) from public.documents d, jsonb_array_elements(d.donnees->'lignes') x
                where d.entreprise_code = private.mon_entreprise() and d.collection = 'livraisons' and not d.supprime and d.id <> p_id
                  and d.donnees->>'venteId' = nouveau->>'venteId' and d.donnees->>'statut' <> 'annulee' and x->>'produitId' = l->>'produitId'), 0)
              > coalesce((select sum((v->>'quantite')::numeric) from jsonb_array_elements(vente->'lignes') v where v->>'produitId' = l->>'produitId'), 0)) then
        return 'Quantité à livrer supérieure à la quantité commandée';
      end if;
    else
      if nouveau->'lignes' is distinct from ancien->'lignes' or nouveau->>'venteId' is distinct from ancien->>'venteId' or nouveau->>'numero' is distinct from ancien->>'numero' then
        return 'Bon de livraison : produits et quantités figés';
      end if;
      if s_avant is distinct from s_apres then
        if s_avant = 'a_livrer' and s_apres = 'livree' then
          if r not in ('dg', 'magasinier', 'responsable_production') then return 'Seul le magasin confirme une livraison'; end if;
        elsif s_avant = 'a_livrer' and s_apres = 'annulee' then
          if r not in ('dg', 'commercial') then return 'Annulation d''un bon de livraison réservée au DG et au commercial'; end if;
        else
          return format('Changement de statut impossible : %s → %s', s_avant, s_apres);
        end if;
      elsif r not in ('dg', 'commercial', 'magasinier', 'responsable_production') then
        return 'Bon de livraison non modifiable avec ce rôle';
      end if;
    end if;
  when 'mouvementsProduits' then
    if ancien is not null or p_supprime then return 'Un mouvement de produits ne se modifie pas (faire un mouvement inverse)'; end if;
    if coalesce((nouveau->>'quantite')::numeric, 0) <= 0 then return 'Quantité invalide'; end if;
    case nouveau->>'type'
    when 'production' then
      if r not in ('dg', 'magasinier', 'responsable_production') then return 'Saisie de production non autorisée'; end if;
    when 'sortie' then
      if r not in ('dg', 'magasinier', 'responsable_production') then return 'Sortie de produits non autorisée'; end if;
      liv := private.doc_vente('livraisons', nouveau->>'livraisonId');
      if liv is null or liv->>'statut' <> 'livree' then return 'Une sortie de produits se fait sur un bon de livraison livré'; end if;
      if exists (select 1 from jsonb_array_elements(liv->'lignes') l where l->>'produitId' = nouveau->>'produitId'
                 and (l->>'quantite')::numeric < (nouveau->>'quantite')::numeric + coalesce((select sum((d.donnees->>'quantite')::numeric) from public.documents d
                   where d.entreprise_code = private.mon_entreprise() and d.collection = 'mouvementsProduits' and d.id <> p_id
                     and d.donnees->>'livraisonId' = nouveau->>'livraisonId' and d.donnees->>'produitId' = nouveau->>'produitId'), 0))
         or not exists (select 1 from jsonb_array_elements(liv->'lignes') l where l->>'produitId' = nouveau->>'produitId') then
        return 'Sortie différente du bon de livraison';
      end if;
    when 'ajustement_plus', 'ajustement_moins' then
      if r not in ('dg', 'responsable_production') then return 'Ajustement d''inventaire réservé au DG et au responsable de production'; end if;
      if coalesce(trim(nouveau->>'commentaire'), '') = '' then return 'Un ajustement d''inventaire doit être justifié'; end if;
    else return 'Type de mouvement inconnu';
    end case;
  when 'encaissements' then
    if r not in ('dg', 'daf', 'comptable') then return 'Encaissements réservés au DG, au DAF et au comptable'; end if;
    if p_supprime then return 'Un encaissement ne se supprime pas (l''annuler)'; end if;
    if ancien is not null then
      -- Seule modification possible : l'annulation (erreur de saisie), par le DG ou le DAF
      if (nouveau - 'annule' - 'motifAnnulation' - 'modifieLe' - 'modifiePar' - '_version') is distinct from (ancien - 'annule' - 'motifAnnulation' - 'modifieLe' - 'modifiePar' - '_version')
         or not coalesce((nouveau->>'annule')::boolean, false) or r not in ('dg', 'daf') then
        return 'Un encaissement ne se modifie pas (seule l''annulation par le DG ou le DAF est possible)';
      end if;
      return '';
    end if;
    if coalesce((nouveau->>'montant')::numeric, 0) <= 0 then return 'Montant invalide'; end if;
    if nouveau->>'mode' not in ('especes', 'virement', 'mobile_money', 'cheque') then return 'Mode de paiement inconnu'; end if;
    vente := private.doc_vente('ventes', nouveau->>'venteId');
    if vente is null or vente->>'statut' <> 'facturee' then return 'Un encaissement se fait sur une facture émise'; end if;
    select coalesce(sum((d.donnees->>'montant')::numeric), 0) into deja from public.documents d
      where d.entreprise_code = private.mon_entreprise() and d.collection = 'encaissements' and not d.supprime and d.id <> p_id
        and d.donnees->>'venteId' = nouveau->>'venteId' and not coalesce((d.donnees->>'annule')::boolean, false);
    total := (vente->>'totalTTC')::numeric;
    if deja + (nouveau->>'montant')::numeric > total + 1 then return 'Montant supérieur au reste à payer de la facture'; end if;
  else
    return 'Type de document inconnu';
  end case;
  return '';
end $$;

-- ---------- 6. refus_ecriture : les collections de vente passent par refus_vente ----------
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
  -- v0.18 : collections des ventes (à l'échelle de l'entreprise, sans chantier)
  if p_collection in ('produits', 'tarifs', 'clients', 'ventes', 'livraisons', 'mouvementsProduits', 'encaissements') then
    return private.refus_vente(p_collection, p_id, ancien, nouveau, p_supprime);
  end if;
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

-- ---------- 7. Documents de l'entreprise : le commercial et le responsable de production y ont accès (niveau « tous ») ----------
-- (peut_lire_fichier accepte déjà tout rôle actif pour le niveau « tous » : rien à changer)
