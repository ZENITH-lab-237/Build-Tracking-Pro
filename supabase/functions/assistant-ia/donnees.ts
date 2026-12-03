/**
 * Résumé chiffré des données d'une entreprise pour l'assistant IA (versions 0.13 à 0.15 : étapes, poste des auteurs).
 *
 * - Lu avec la session de la PERSONNE (règles RLS du serveur) : l'assistant ne reçoit que ce qu'elle a
 *   déjà le droit de voir (ses chantiers ; marges seulement pour DG / DAF / comptable).
 * - En plus, seules les rubriques que le RÔLE voit à l'écran sont gardées (v0.14) : budget et dépenses,
 *   marges, achats et stock (paramètre « voit », calculé avec droits.ts).
 * - Les CALCULS sont faits ici (sommes, pourcentages, stocks) : l'IA ne fait qu'expliquer des chiffres
 *   déjà justes. Aucun nom de personne, téléphone ou identifiant de compte n'est transmis.
 */
type Doc = { collection: string; id: string; chantier_id: string | null; donnees: Record<string, unknown> };

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const txt = (v: unknown, max = 160) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export type Visibilite = { budget: boolean; marges: boolean; achatsStocks: boolean; ventes?: boolean; stockProduits?: boolean };

export function resumer(docs: Doc[], voit: Visibilite = { budget: true, marges: true, achatsStocks: true }, aujourdHui = new Date()) {
  const par = (c: string) => docs.filter((d) => d.collection === c).map((d) => d.donnees);
  const chantiers = par('chantiers');
  const lignes = par('lignesBudget');
  const depenses = par('depenses');
  const marges = par('marges');
  const achats = par('demandesAchat');
  const articles = par('articles');
  const mouvements = par('mouvementsStock');
  const rapports = par('rapports');
  const signalements = par('signalements');
  const etapes = par('etapes');
  const auj = aujourdHui.toISOString().slice(0, 10);
  const nomArticle = new Map(articles.map((a) => [String(a.id), a]));
  const il7j = new Date(aujourdHui.getTime() - 7 * 86400000).toISOString().slice(0, 10);

  const resume = chantiers.map((c) => {
    const id = String(c.id);
    const sesLignes = lignes.filter((l) => l.chantierId === id);
    const sesDepenses = depenses.filter((d) => d.chantierId === id);
    const budget = sesLignes.reduce((s, l) => s + n(l.montantPrevu), 0);
    const depense = sesDepenses.reduce((s, d) => s + n(d.montant), 0);
    const consomme = pct(depense, budget);
    const avancement = n(c.avancement);

    // Lignes de budget dépassées ou presque (>= 90 %)
    const lignesTendues = sesLignes.map((l) => {
      const dep = sesDepenses.filter((d) => d.ligneBudgetId === l.id).reduce((s, d) => s + n(d.montant), 0);
      return { ligne: txt(l.libelle, 80), prevu: n(l.montantPrevu), depense: dep, consomme_pct: pct(dep, n(l.montantPrevu)) };
    }).filter((l) => (l.consomme_pct ?? 0) >= 90).sort((a, b) => (b.consomme_pct ?? 0) - (a.consomme_pct ?? 0)).slice(0, 5);

    const marge = marges.find((m) => m.chantierId === id || m.id === id);
    const sesAchats = achats.filter((a) => a.chantierId === id);
    const montantDA = (a: Record<string, unknown>) => n(a.quantite) * n(a.prixUnitaireEstime);
    const parStatut: Record<string, { nombre: number; montant_estime?: number }> = {};
    for (const a of sesAchats) {
      const s = String(a.statut || 'inconnu');
      parStatut[s] ??= { nombre: 0 };
      parStatut[s].nombre++;
      // v0.15 : pas de montants sans accès au budget (magasinier...)
      if (voit.budget) parStatut[s].montant_estime = (parStatut[s].montant_estime || 0) + montantDA(a);
    }
    const enAttente = sesAchats.filter((a) => a.statut === 'en_attente').map((a) => ({
      numero: txt(a.numero, 20), article: txt((nomArticle.get(String(a.articleId)) as Record<string, unknown> | undefined)?.nom, 60),
      ...(voit.budget ? { montant_estime: montantDA(a) } : {}), urgence: txt(a.urgence, 20),
    })).slice(0, 8);

    // Stock du chantier par article (entrées - sorties), alertes sous le seuil
    const stock = new Map<string, number>();
    for (const m of mouvements.filter((x) => x.chantierId === id)) {
      const signe = m.type === 'sortie' ? -1 : 1;
      stock.set(String(m.articleId), (stock.get(String(m.articleId)) || 0) + signe * n(m.quantite));
    }
    const alertesStock = [...stock.entries()].map(([art, q]) => {
      const a = nomArticle.get(art) as Record<string, unknown> | undefined;
      return { article: txt(a?.nom, 60), quantite: q, unite: txt(a?.unite, 15), seuil: n(a?.seuilAlerte) };
    }).filter((x) => x.seuil > 0 && x.quantite <= x.seuil);

    const rapports7j = rapports.filter((r) => r.chantierId === id && String(r.date) >= il7j);
    const problemes = rapports7j.filter((r) => txt(r.problemes || r.incidents)).slice(0, 3)
      .map((r) => ({ date: txt(r.date, 10), probleme: txt(r.problemes || r.incidents) }));
    const ouverts = signalements.filter((s) => s.chantierId === id && s.statut !== 'traite' && s.statut !== 'ferme');
    // Étapes de construction (v0.15) : l'avancement du chantier en est la moyenne pondérée
    const sesEtapes = etapes.filter((e) => e.chantierId === id).sort((a, b) => n(a.ordre) - n(b.ordre));

    return {
      chantier: txt(c.nom, 80), ville: txt(c.ville, 40), statut: txt(c.statut, 20),
      debut: txt(c.dateDebut, 10), fin_prevue: txt(c.dateFinPrevue, 10),
      avancement_pct: avancement,
      ...(voit.budget ? {
        budget_prevu: budget, depense_a_ce_jour: depense, budget_consomme_pct: consomme,
        // Écart positif : le chantier dépense plus vite qu'il n'avance
        ecart_depense_moins_avancement_points: consomme === null ? null : Math.round((consomme - avancement) * 10) / 10,
        lignes_budget_tendues: lignesTendues,
      } : {}),
      ...(voit.marges && marge ? { montant_marche: n(marge.montantMarche), marge_prevue_pct: n(marge.margePrevuePct) } : {}),
      ...(voit.achatsStocks ? { achats_par_statut: parStatut, achats_en_attente: enAttente, stock_sous_seuil: alertesStock } : {}),
      rapports_7_derniers_jours: {
        nombre: rapports7j.length,
        effectif_moyen: rapports7j.length ? Math.round(rapports7j.reduce((s, r) => s + n(r.effectif), 0) / rapports7j.length) : null,
        problemes_signales: problemes,
      },
      signalements_ouverts: ouverts.slice(0, 5).map((s) => ({ titre: txt(s.titre, 80), urgence: txt(s.urgence, 20), type: txt(s.type, 20), signale_par_poste: txt(s.auteurPoste, 60) })),
      etapes: sesEtapes.map((e) => ({ etape: txt(e.nom, 80), poids_pct: n(e.poids), avancement_pct: n(e.avancement), fin_prevue: txt(e.dateFinPrevue, 10),
        en_retard: Boolean(e.dateFinPrevue) && String(e.dateFinPrevue) < auj && n(e.avancement) < 100 })),
      nombre_signalements_ouverts: ouverts.length,
    };
  });

  const enCours = resume.filter((c) => c.statut !== 'termine');

  // v0.18 : ventes des produits (seulement si le rôle les voit ; les règles RLS du serveur filtrent déjà)
  const mois = aujourdHui.toISOString().slice(0, 7);
  const ventes = voit.ventes ? par('ventes') : [];
  const encaissements = voit.ventes ? par('encaissements').filter((e) => !e.annule) : [];
  const factures = ventes.filter((v) => v.statut === 'facturee');
  const encaisse = (v: Record<string, unknown>) => encaissements.filter((e) => e.venteId === v.id).reduce((s, e) => s + n(e.montant), 0);
  const resteFacture = (v: Record<string, unknown>) => Math.max(n(v.totalTTC) - encaisse(v), 0);
  const mvtsProduits = voit.stockProduits ? par('mouvementsProduits') : [];
  const stockProduits = voit.stockProduits ? par('produits').filter((p) => p.actif !== false).map((p) => {
    const m = mvtsProduits.filter((x) => x.produitId === p.id);
    const q = m.reduce((s, x) => s + (['production', 'ajustement_plus'].includes(String(x.type)) ? 1 : -1) * n(x.quantite), 0);
    return { produit: txt(p.nom, 80), en_stock: q, unite: txt(p.unite, 20), sous_le_seuil: p.seuilAlerte != null && q <= n(p.seuilAlerte) };
  }) : [];
  const ventesResume = voit.ventes ? {
    facture_ht_ce_mois: factures.filter((v) => String(v.dateFacture || '').startsWith(mois)).reduce((s, v) => s + n(v.totalHT), 0),
    encaisse_ce_mois: encaissements.filter((e) => String(e.date || '').startsWith(mois)).reduce((s, e) => s + n(e.montant), 0),
    reste_a_encaisser: factures.reduce((s, v) => s + resteFacture(v), 0),
    factures_en_retard: factures.filter((v) => v.dateEcheance && String(v.dateEcheance) < aujourdHui.toISOString().slice(0, 10) && resteFacture(v) > 0)
      .map((v) => ({ facture: txt(v.numeroFacture, 20), client: txt(v.clientNom, 80), reste: resteFacture(v), echeance: txt(v.dateEcheance, 10) })).slice(0, 10),
    devis_en_attente: ventes.filter((v) => v.statut === 'devis').length,
    commandes_en_cours: ventes.filter((v) => v.statut === 'commande').length,
  } : null;
  const livraisonsAFaire = voit.stockProduits ? par('livraisons').filter((l) => l.statut === 'a_livrer').length : 0;

  return {
    ...(ventesResume ? { ventes: ventesResume } : {}),
    ...(voit.stockProduits ? { stock_produits_finis: stockProduits, bons_de_livraison_a_livrer: livraisonsAFaire } : {}),
    date_du_jour: aujourdHui.toISOString().slice(0, 10),
    nombre_chantiers_visibles: resume.length,
    rubriques_non_visibles_pour_ce_role: [!voit.budget && 'budget et dépenses', !voit.marges && 'marges et montant des marchés',
      !voit.achatsStocks && 'achats et stock', !voit.ventes && 'ventes et prix de vente'].filter(Boolean),
    ...(voit.budget ? {
      totaux_chantiers_en_cours: {
        budget_prevu: enCours.reduce((s, c) => s + (c.budget_prevu || 0), 0),
        depense_a_ce_jour: enCours.reduce((s, c) => s + (c.depense_a_ce_jour || 0), 0),
        chantiers_qui_depensent_plus_vite_qu_ils_n_avancent: enCours.filter((c) => (c.ecart_depense_moins_avancement_points ?? 0) > 10).map((c) => c.chantier),
      },
    } : {}),
    chantiers: resume,
  };
}
