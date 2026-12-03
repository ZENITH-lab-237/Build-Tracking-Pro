/**
 * views/tableau-bord.js — Tableau de bord de la direction.
 *
 * Répond en un coup d'œil aux questions de la direction :
 *   - Combien a-t-on dépensé par rapport au budget ?
 *   - Quels chantiers dérapent (dépenses > avancement) ?
 *   - Quelles alertes demandent une décision (achats à valider, stock bas, sécurité...) ?
 *
 * Les marges ne sont lues QUE si le rôle y a droit (collection séparée "marges").
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget, calculerAlertes, ECART_DERAPAGE } from '../metier.js';
import { icone } from '../icones.js';
import { esc, fcfa, fcfaCourt, pourcent, niveauBudget, pastille, dateFr, aujourdhui } from '../utils.js';
import { exporterCsv } from '../export.js';
import { etatVide } from '../app.js';

export async function afficher(conteneur) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const voirMarges = auth.peut('voirMarges');
  const marges = voirMarges ? await store.lister('marges') : []; // données sensibles : chargées seulement si autorisé

  // Résumé de chaque chantier
  const lignes = [];
  for (const c of chantiers) {
    const budget = await resumeBudget(c.id);
    const marge = marges.find((m) => m.chantierId === c.id);
    const ecart = budget.pct - (c.avancement || 0); // > 0 : on dépense plus vite qu'on avance
    lignes.push({ chantier: c, budget, marge, ecart, derape: ecart > ECART_DERAPAGE });
  }

  const totalPrevu = lignes.reduce((t, l) => t + l.budget.prevu, 0);
  const totalReel = lignes.reduce((t, l) => t + l.budget.reel, 0);
  const derapages = lignes.filter((l) => l.derape);
  const alertes = await calculerAlertes(chantiers);
  const demandesAttente = await store.lister('demandesAchat', (d) => d.statut === 'en_attente' && auth.estMembre(d.chantierId));
  const montantAttente = demandesAttente.reduce((t, d) => t + d.quantite * d.prixUnitaireEstime, 0);
  const signalements = await store.lister('signalements', (s) => s.statut === 'ouvert' && auth.estMembre(s.chantierId));
  const totalMarche = marges.reduce((t, m) => t + Number(m.montantMarche || 0), 0);

  // Le bandeau du haut (la « une ») : interprétation fidèle et concise des données générales (v0.16).
  // Le titre reprend le fait le plus important, dans cet ordre : alertes critiques, dérapages,
  // étapes en retard, puis la situation normale. Les lignes dessous résument les chiffres clés.
  const { titre, constats, ton: tonUne } = interpreter({ lignes, chantiers, derapages, alertes, demandesAttente, montantAttente, signalements, totalPrevu, totalReel });

  conteneur.innerHTML = `
    <section class="une une-${tonUne}">
      <div>
        <p class="surtitre">Situation au ${dateFr(aujourdhui())} · ${chantiers.length} chantier${chantiers.length > 1 ? 's' : ''}</p>
        <h2>${esc(titre)}</h2>
        ${constats.length ? `<ul class="une-constats">${constats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      </div>
      ${auth.peut('exporter') ? `<button class="btn btn-secondaire" id="btn-export" type="button">${icone('telecharger', 18)}Exporter</button>` : ''}
    </section>

    <div class="tuiles">
      <div class="tuile">
        <span class="tuile-label">Budget engagé</span>
        <span class="tuile-valeur">${fcfaCourt(totalPrevu)}</span>
        <span class="tuile-detail">${chantiers.length} chantier(s)${voirMarges && totalMarche ? ` · marchés ${fcfaCourt(totalMarche)}` : ''}</span>
      </div>
      <div class="tuile">
        <span class="tuile-label">Dépensé à ce jour</span>
        <span class="tuile-valeur">${fcfaCourt(totalReel)}</span>
        <div class="jauge jauge-fine"><div class="jauge-remplie ${niveauBudget(pourcent(totalReel, totalPrevu)).classe}" style="width:${Math.min(pourcent(totalReel, totalPrevu), 100)}%"></div></div>
        <span class="tuile-detail">${pourcent(totalReel, totalPrevu)} % du budget</span>
      </div>
      <a class="tuile tuile-lien" href="#/achats?filtre=en_attente">
        <span class="tuile-label">Achats à valider</span>
        <span class="tuile-valeur">${demandesAttente.length}</span>
        <span class="tuile-detail">${fcfaCourt(montantAttente)} en attente</span>
      </a>
      <a class="tuile tuile-lien" href="#/signalements">
        <span class="tuile-label">Signalements ouverts</span>
        <span class="tuile-valeur">${signalements.length}</span>
        <span class="tuile-detail">${signalements.filter((s) => s.urgence === 'urgent').length} urgent(s)</span>
      </a>
    </div>

    <div class="grille-tableau">
      <section>
        <h3 class="section-titre">Budget consommé et avancement des travaux</h3>
        <p class="aide">Pour chaque chantier : la part du budget déjà dépensée, puis l'avancement réel.
          Un écart de plus de ${ECART_DERAPAGE} points signale un dérapage.</p>
        <div class="carte liste-chantiers">
          ${lignes.map((l) => {
            const n = niveauBudget(l.budget.pct);
            return `
            <a class="ligne-chantier" href="#/chantier/${esc(l.chantier.id)}">
              <div class="ligne-titre">
                <div><strong>${esc(l.chantier.nom)}</strong>
                  <div class="meta">${fcfaCourt(l.budget.reel)} sur ${fcfaCourt(l.budget.prevu)}${l.marge ? ` · ${icone('cadenas', 13)} marge prévue ${l.marge.margePrevuePct} %` : ''}</div></div>
                ${l.derape ? pastille('attention', 'derapage', `Écart +${l.ecart} pts`) : pastille(n.classe, n.icone, n.texte)}
              </div>
              <div class="barres">
                <span>Budget</span>
                <div class="jauge"><div class="jauge-remplie ${n.classe}" style="width:${Math.min(l.budget.pct, 100)}%"></div></div>
                <strong>${l.budget.pct} %</strong>
                <span>Travaux</span>
                <div class="jauge"><div class="jauge-remplie neutre" style="width:${Math.min(l.chantier.avancement || 0, 100)}%"></div></div>
                <strong>${l.chantier.avancement || 0} %</strong>
              </div>
            </a>`;
          }).join('') || etatVide('chantier', 'Aucun chantier')}
        </div>

        <details class="carte details-tableau">
          <summary>Voir les chiffres sous forme de tableau</summary>
          <div class="defilement">
            <table class="tableau">
              <thead><tr><th>Chantier</th><th class="num">Prévu</th><th class="num">Dépensé</th><th class="num">Budget</th><th class="num">Travaux</th><th class="num">Écart</th></tr></thead>
              <tbody>
                ${lignes.map((l) => `<tr>
                  <td>${esc(l.chantier.nom)}</td>
                  <td class="num">${fcfa(l.budget.prevu)}</td>
                  <td class="num">${fcfa(l.budget.reel)}</td>
                  <td class="num">${l.budget.pct} %</td>
                  <td class="num">${l.chantier.avancement || 0} %</td>
                  <td class="num">${l.ecart > 0 ? '+' : ''}${l.ecart} pts</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section>
        <h3 class="section-titre">Alertes <span class="compteur-titre">${alertes.length}</span></h3>
        ${alertes.length ? `
          <!-- La liste défile seule (la page ne s'allonge pas) ; les plus graves en premier -->
          <ul class="liste-alertes liste-alertes-defilante" tabindex="0" aria-label="Alertes (faire défiler)">
            ${alertes.map((a) => `<li class="alerte alerte-${a.niveau}"><a href="${esc(a.lien)}">${icone(a.icone, 18)}<span>${esc(a.texte)}</span></a></li>`).join('')}
          </ul>` : etatVide('ok', 'Aucune alerte', 'Tous les indicateurs sont au vert.')}
      </section>
    </div>
  `;

  // Export Excel du tableau de bord
  conteneur.querySelector('#btn-export')?.addEventListener('click', () => {
    const colonnes = [
      { titre: 'Chantier', valeur: (l) => l.chantier.nom },
      { titre: 'Ville', valeur: (l) => l.chantier.ville },
      { titre: 'Budget prévu (FCFA)', valeur: (l) => l.budget.prevu },
      { titre: 'Dépensé (FCFA)', valeur: (l) => l.budget.reel },
      { titre: '% budget', valeur: (l) => l.budget.pct },
      { titre: '% avancement', valeur: (l) => l.chantier.avancement || 0 },
    ];
    if (voirMarges) {
      colonnes.push({ titre: 'Montant du marché (FCFA)', valeur: (l) => l.marge?.montantMarche ?? '' });
      colonnes.push({ titre: 'Marge prévue %', valeur: (l) => l.marge?.margePrevuePct ?? '' });
    }
    exporterCsv('tableau_de_bord.csv', colonnes, lignes);
  });
}

/** Pluriel simple : pl(2, 'chantier') -> « 2 chantiers » */
const pl = (n, mot, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;

/**
 * Interprétation des données générales pour le bandeau du haut (v0.16).
 * Renvoie { titre, constats: [phrases courtes], ton: 'critique' | 'attention' | 'ok' }.
 * Uniquement des faits tirés des chiffres affichés : aucune recommandation.
 */
export function interpreter({ lignes, chantiers, derapages, alertes, demandesAttente, montantAttente, signalements, totalPrevu, totalReel }) {
  const enCours = lignes.filter((l) => l.chantier.statut === 'en_cours' || l.chantier.statut === 'preparation');
  const critiques = alertes.filter((a) => a.niveau === 'critique');
  const retards = alertes.filter((a) => a.type === 'etape_retard');
  const urgents = signalements.filter((s) => s.urgence === 'urgent');
  // Avancement moyen pondéré par le budget des chantiers en cours
  const poids = enCours.reduce((t, l) => t + l.budget.prevu, 0);
  const avancementMoyen = poids ? Math.round(enCours.reduce((t, l) => t + (l.chantier.avancement || 0) * l.budget.prevu, 0) / poids) : null;
  const pctDepense = totalPrevu ? Math.round((totalReel / totalPrevu) * 100) : 0;

  let titre; let ton = 'ok';
  if (!chantiers.length) {
    titre = 'Aucun chantier pour l\'instant';
  } else if (critiques.length) {
    ton = 'critique';
    titre = `${pl(critiques.length, 'alerte critique', 'alertes critiques')}${derapages.length ? ` · ${pl(derapages.length, 'chantier en dérapage', 'chantiers en dérapage')}` : ''}`;
  } else if (derapages.length) {
    ton = 'attention';
    titre = `${derapages.length} chantier${derapages.length > 1 ? 's' : ''} sur ${chantiers.length} dépense${derapages.length > 1 ? 'nt' : ''} plus vite qu'il${derapages.length > 1 ? 's' : ''} n'avance${derapages.length > 1 ? 'nt' : ''}`;
  } else if (retards.length) {
    ton = 'attention';
    titre = `${pl(retards.length, 'étape de construction en retard', 'étapes de construction en retard')}`;
  } else {
    titre = 'Les chantiers avancent au rythme de leurs dépenses';
  }

  const constats = [];
  if (critiques.length) constats.push(critiques[0].texte);
  if (totalPrevu) {
    constats.push(`Dépensé : ${fcfaCourt(totalReel)} sur ${fcfaCourt(totalPrevu)} (${pctDepense} %)${avancementMoyen !== null ? ` · avancement moyen des chantiers en cours : ${avancementMoyen} %` : ''}`);
  }
  if (derapages.length) constats.push(`Le plus fort écart : ${derapages.sort((a, b) => b.ecart - a.ecart)[0].chantier.nom} (+${derapages[0].ecart} pts)`);
  if (retards.length && (critiques.length || derapages.length)) constats.push(pl(retards.length, 'étape en retard', 'étapes en retard'));
  if (demandesAttente.length) constats.push(`${pl(demandesAttente.length, 'achat à valider', 'achats à valider')} (${fcfaCourt(montantAttente)})`);
  if (signalements.length) constats.push(`${pl(signalements.length, 'signalement ouvert', 'signalements ouverts')}${urgents.length ? `, dont ${urgents.length} urgent${urgents.length > 1 ? 's' : ''}` : ''}`);
  return { titre, constats: constats.slice(0, 5), ton };
}
