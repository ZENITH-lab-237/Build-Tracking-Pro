/**
 * views/maintenance.js — Console de maintenance et d'analyse (compte développeurs uniquement).
 *
 * Elle sert à diagnostiquer un problème signalé sur le terrain, SANS montrer les chiffres
 * sensibles (marges, montants) : seulement des compteurs et des informations techniques.
 *
 * Sections :
 *   1. Santé de l'application (version, réseau, stockage du téléphone)
 *   2. Volume des données par collection
 *   3. Synchronisation (file d'attente)
 *   4. Activité : utilisation par module et par personne (30 derniers jours)
 *   5. Sécurité : connexions réussies et échouées
 *   6. Erreurs techniques capturées
 *   7. Sauvegarde / restauration complète, cache, réinitialisation
 */

import * as db from '../db.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { confirmer, information } from '../ui.js';
import { nombreEnAttente, synchroniser, derniereSynchro, purgerFileEnvoyee, estEnLigne } from '../sync.js';
import { lireErreurs, effacerErreurs } from '../diagnostic.js';
import { chargerDonneesDemo } from '../seed.js';
import { VERSION_APP, DATE_VERSION } from '../version.js';
import { esc, dateHeureFr, decalerJours, aujourdhui, toast, pastille, nombre } from '../utils.js';
import { rafraichir, allerA } from '../app.js';
import * as plateforme from '../plateforme.js';
import { creerEntrepriseCliente } from '../entreprises-clientes.js';
import { formulaire } from '../ui.js';

/** Noms lisibles des collections */
const NOMS = {
  parametres: 'Paramètres', utilisateurs: 'Comptes', chantiers: 'Chantiers', marges: 'Marges', lignesBudget: 'Lignes de budget',
  depenses: 'Dépenses', articles: 'Articles', mouvementsStock: 'Mouvements de stock', demandesAchat: 'Demandes d\'achat',
  rapports: 'Rapports', conversations: 'Conversations', messages: 'Messages', signalements: 'Signalements', journal: 'Historique', fileSync: 'File de synchronisation',
};

const ko = (octets) => {
  if (octets > 1024 ** 3) return `${(octets / 1024 ** 3).toFixed(1)} Go`;
  if (octets > 1024 ** 2) return `${(octets / 1024 ** 2).toFixed(1)} Mo`;
  return `${Math.max(1, Math.round(octets / 1024))} Ko`;
};

export async function afficher(conteneur) {
  // --- Lecture de toutes les collections (compteurs et tailles uniquement) ---
  const donnees = {};
  for (const nom of db.COLLECTIONS) donnees[nom] = await db.toutLire(nom);
  const tailles = Object.fromEntries(Object.entries(donnees).map(([nom, docs]) => [nom, new Blob([JSON.stringify(docs)]).size]));
  const totalOctets = Object.values(tailles).reduce((t, n) => t + n, 0);
  const nbPhotos = donnees.rapports.reduce((t, r) => t + (r.photos?.length || 0), 0)
    + donnees.signalements.reduce((t, s) => t + (s.photos?.length || 0), 0)
    + donnees.depenses.filter((d) => d.justificatif).length;

  // --- Stockage du navigateur ---
  let stockage = null;
  let persistant = false;
  try {
    stockage = await navigator.storage?.estimate();
    persistant = await navigator.storage?.persisted();
  } catch { /* non disponible */ }

  // --- Synchronisation ---
  const attente = await nombreEnAttente();
  const envoyees = donnees.fileSync.filter((op) => op.envoye).length;

  // --- Activité (30 jours) ---
  const depuis = decalerJours(aujourdhui(), -30);
  const journal = donnees.journal.filter((j) => j.date.slice(0, 10) >= depuis);
  const actionsMetier = journal.filter((j) => !['connexion', 'echec_connexion'].includes(j.action));
  const parModule = {};
  for (const j of actionsMetier) parModule[j.collection] = (parModule[j.collection] || 0) + 1;
  const modules = Object.entries(parModule).sort((a, b) => b[1] - a[1]);
  const maxModule = Math.max(1, ...modules.map(([, n]) => n));
  const parPersonne = {};
  for (const j of actionsMetier) parPersonne[j.utilisateurNom] = (parPersonne[j.utilisateurNom] || 0) + 1;
  const personnes = Object.entries(parPersonne).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const depuis7 = decalerJours(aujourdhui(), -7);
  const connexions7 = donnees.journal.filter((j) => j.date.slice(0, 10) >= depuis7 && j.action === 'connexion');
  const echecs7 = donnees.journal.filter((j) => j.date.slice(0, 10) >= depuis7 && j.action === 'echec_connexion');
  const actifs7 = new Set(connexions7.map((j) => j.utilisateurId)).size;
  const bloques = donnees.utilisateurs.filter((u) => u.bloqueJusqua && Date.now() < u.bloqueJusqua);
  const erreurs = lireErreurs();
  const cacheSw = (await caches?.keys?.().catch(() => [])) || [];
  const code = plateforme.codeCourant();
  const clientes = (await plateforme.listerEntreprises()).sort((a, b) => a.code.localeCompare(b.code));

  conteneur.innerHTML = `
    <section class="une">
      <div>
        <p class="surtitre">Console technique · accès développeurs · entreprise ${esc(code)}</p>
        <h2>${erreurs.length ? `${erreurs.length} erreur(s) technique(s) à examiner` : 'Aucune erreur technique enregistrée sur cet appareil'}</h2>
      </div>
      <a class="btn btn-secondaire" href="#/entreprise">${icone('entreprise', 18)}Profil de l'entreprise</a>
    </section>

    <div class="tuiles">
      <div class="tuile"><span class="tuile-label">Version</span><span class="tuile-valeur">${esc(VERSION_APP)}</span><span class="tuile-detail">du ${esc(DATE_VERSION)} · cache ${esc(cacheSw.join(', ') || 'aucun')}</span></div>
      <div class="tuile"><span class="tuile-label">Réseau</span><span class="tuile-valeur">${estEnLigne() ? 'En ligne' : 'Hors ligne'}</span><span class="tuile-detail">${attente} opération(s) en attente</span></div>
      <div class="tuile"><span class="tuile-label">Stockage utilisé</span><span class="tuile-valeur">${stockage ? ko(stockage.usage) : ko(totalOctets)}</span><span class="tuile-detail">${stockage?.quota ? `sur ${ko(stockage.quota)} · ` : ''}${persistant ? 'protégé' : 'non protégé'}</span></div>
      <div class="tuile"><span class="tuile-label">Utilisateurs actifs (7 j)</span><span class="tuile-valeur">${actifs7}</span><span class="tuile-detail">${connexions7.length} connexion(s)</span></div>
    </div>

    <div class="grille-tableau">
      <section>
        <h3 class="section-titre">Utilisation par module (30 jours)</h3>
        <div class="carte">
          ${modules.map(([nom, n]) => `
            <div class="barre-stat">
              <span>${esc(NOMS[nom] || nom)}</span>
              <div class="jauge"><div class="jauge-remplie neutre" style="width:${Math.round((n / maxModule) * 100)}%"></div></div>
              <strong class="num">${n}</strong>
            </div>`).join('') || '<p class="aide">Aucune saisie sur les 30 derniers jours.</p>'}
        </div>

        <h3 class="section-titre">Personnes les plus actives (30 jours)</h3>
        <div class="carte defilement">
          <table class="tableau">
            <thead><tr><th>Personne</th><th class="num">Saisies</th></tr></thead>
            <tbody>${personnes.map(([nom, n]) => `<tr><td>${esc(nom)}</td><td class="num">${n}</td></tr>`).join('') || '<tr><td colspan="2">Aucune activité.</td></tr>'}</tbody>
          </table>
        </div>

        <h3 class="section-titre">Volume des données</h3>
        <div class="carte defilement">
          <table class="tableau">
            <thead><tr><th>Collection</th><th class="num">Documents</th><th class="num">Taille</th></tr></thead>
            <tbody>
              ${db.COLLECTIONS.map((nom) => `<tr><td>${esc(NOMS[nom] || nom)}</td><td class="num">${nombre(donnees[nom].length)}</td><td class="num">${ko(tailles[nom])}</td></tr>`).join('')}
              <tr><td><strong>Total</strong> (dont ${nbPhotos} photo(s))</td><td></td><td class="num"><strong>${ko(totalOctets)}</strong></td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 class="section-titre">Sécurité (7 jours)</h3>
        <div class="carte">
          <dl class="infos">
            <dt>Connexions réussies</dt><dd>${connexions7.length}</dd>
            <dt>Échecs de connexion</dt><dd>${echecs7.length ? `<span class="texte-attention">${echecs7.length}</span>` : '0'}</dd>
            <dt>Comptes bloqués</dt><dd>${bloques.length ? bloques.map((u) => esc(u.nom)).join(', ') : 'Aucun'}</dd>
            <dt>Mots de passe temporaires</dt><dd>${donnees.utilisateurs.filter((u) => u.doitChangerMdp).length}</dd>
          </dl>
          <a class="btn btn-fantome btn-petit" href="#/comptes">${icone('utilisateurs', 16)}Gérer les comptes</a>
        </div>

        <h3 class="section-titre">Synchronisation</h3>
        <div class="carte">
          <dl class="infos">
            <dt>En attente</dt><dd>${attente}</dd>
            <dt>Déjà envoyées (gardées)</dt><dd>${envoyees}</dd>
            <dt>Dernière synchronisation</dt><dd>${derniereSynchro() ? dateHeureFr(derniereSynchro()) : '—'}</dd>
          </dl>
          <div class="actions-carte">
            <button class="btn btn-secondaire btn-petit" id="btn-sync" type="button">${icone('synchro', 16)}Synchroniser</button>
            <button class="btn btn-fantome btn-petit" id="btn-purger" type="button">${icone('supprimer', 16)}Purger les envoyées</button>
          </div>
        </div>

        <h3 class="section-titre">Erreurs techniques <span class="compteur-titre">${erreurs.length}</span></h3>
        <div class="carte">
          ${erreurs.length ? `<ul class="liste liste-erreurs">${erreurs.slice(0, 15).map((e) => `
            <li><code>${esc(e.message)}</code><span class="meta">${dateHeureFr(e.date)} · ${esc(e.source)}</span></li>`).join('')}</ul>
            <button class="btn btn-fantome btn-petit" id="btn-effacer-erreurs" type="button">${icone('supprimer', 16)}Effacer le journal</button>`
            : `<p class="aide">${pastille('ok', 'ok', 'Rien à signaler')}</p>`}
        </div>

        <h3 class="section-titre">Entreprises clientes <span class="compteur-titre">${clientes.length}</span></h3>
        <div class="carte">
          <ul class="liste">
            ${clientes.map((e) => `
              <li class="element">
                <span class="element-icone">${icone('entreprise', 18)}</span>
                <div class="element-texte"><strong>${esc(e.raisonSociale)}</strong><span class="meta">Code <code>${esc(e.code)}</code> · créée le ${dateHeureFr(e.creeLe)}${e.demo ? ' · démonstration' : ''}</span></div>
                ${e.code === code ? pastille('ok', 'ok', 'Ouverte') : ''}
              </li>`).join('')}
          </ul>
          <button class="btn btn-primaire btn-petit" id="btn-nouvelle-entreprise" type="button">${icone('plus', 16)}Nouvelle entreprise cliente</button>
          <p class="aide">Avec le serveur connecté, l'entreprise et son code fonctionnent sur tous les téléphones.</p>
        </div>

        <h3 class="section-titre">Sauvegarde et outils</h3>
        <div class="carte outils">
          <button class="btn btn-secondaire" id="btn-sauvegarde" type="button">${icone('sauvegarde', 18)}Télécharger une sauvegarde complète</button>
          <label class="btn btn-secondaire">${icone('importer', 18)}Restaurer une sauvegarde<input type="file" id="fichier-restauration" accept="application/json,.json" hidden></label>
          ${persistant ? '' : `<button class="btn btn-fantome" id="btn-persistant" type="button">${icone('bouclier', 18)}Protéger le stockage de cet appareil</button>`}
          <button class="btn btn-fantome" id="btn-cache" type="button">${icone('synchro', 18)}Vider le cache et recharger</button>
          ${code === 'DEMO' ? `<button class="btn btn-danger-doux" id="btn-reset" type="button">${icone('supprimer', 18)}Réinitialiser les données de démo</button>` : ''}
          <p class="aide">La sauvegarde contient toutes les données, y compris les empreintes des mots de passe : conservez-la en lieu sûr. Les fichiers joints de la messagerie (vocaux, documents) n'y sont pas inclus.</p>
        </div>
      </section>
    </div>
  `;

  /* ---------- Actions ---------- */
  conteneur.querySelector('#btn-sync').addEventListener('click', async () => {
    if (!estEnLigne()) { toast('Pas de réseau', 'info'); return; }
    await synchroniser(); toast('Synchronisation terminée'); rafraichir();
  });
  conteneur.querySelector('#btn-purger').addEventListener('click', async () => {
    const n = await purgerFileEnvoyee(); toast(`${n} opération(s) purgée(s)`); rafraichir();
  });
  conteneur.querySelector('#btn-effacer-erreurs')?.addEventListener('click', () => { effacerErreurs(); rafraichir(); });

  // Demande au navigateur de ne pas effacer les données en cas de manque de place
  conteneur.querySelector('#btn-persistant')?.addEventListener('click', async () => {
    const ok = await navigator.storage?.persist?.();
    toast(ok ? 'Stockage protégé' : 'Le navigateur a refusé (installez l\'application sur l\'écran d\'accueil)', ok ? 'ok' : 'info');
    rafraichir();
  });

  // Sauvegarde complète au format JSON
  conteneur.querySelector('#btn-sauvegarde').addEventListener('click', () => {
    const contenu = JSON.stringify({ application: 'Build Tracking Pro', entreprise: code, version: VERSION_APP, date: new Date().toISOString(), donnees }, null, 1);
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(new Blob([contenu], { type: 'application/json' }));
    lien.download = `sauvegarde_btp_${code}_${aujourdhui()}.json`;
    lien.click();
    setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
    toast('Sauvegarde téléchargée');
  });

  // Restauration : remplace toutes les données par celles du fichier
  conteneur.querySelector('#fichier-restauration').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let sauvegarde;
    try {
      sauvegarde = JSON.parse(await f.text());
      if (sauvegarde.application !== 'Build Tracking Pro' || typeof sauvegarde.donnees !== 'object') throw new Error();
    } catch {
      await information({ titre: 'Fichier invalide', html: '<p>Ce fichier n\'est pas une sauvegarde de Build Tracking Pro.</p>' });
      return;
    }
    // Une sauvegarde ne se restaure que dans l'entreprise d'où elle vient
    if (sauvegarde.entreprise && sauvegarde.entreprise !== code) {
      await information({ titre: 'Mauvaise entreprise', html: `<p>Cette sauvegarde appartient à l'entreprise <code>${esc(sauvegarde.entreprise)}</code>. Ouvrez cette entreprise pour la restaurer.</p>` });
      return;
    }
    const nb = Object.values(sauvegarde.donnees).reduce((t, docs) => t + (Array.isArray(docs) ? docs.length : 0), 0);
    if (!await confirmer(`Remplacer TOUTES les données de cet appareil par la sauvegarde du ${dateHeureFr(sauvegarde.date)} (${nb} documents) ?`, { titre: 'Restauration', ok: 'Restaurer', danger: true })) return;
    for (const nom of db.COLLECTIONS) {
      await db.vider(nom);
      for (const doc of (Array.isArray(sauvegarde.donnees[nom]) ? sauvegarde.donnees[nom] : [])) {
        if (doc && typeof doc.id === 'string') await db.ecrire(nom, doc);
      }
    }
    toast('Sauvegarde restaurée : reconnectez-vous');
    await auth.deconnecter();
    location.reload();
  });

  // Vide le cache du service worker (force le téléchargement de la dernière version)
  conteneur.querySelector('#btn-cache').addEventListener('click', async () => {
    if (!await confirmer('Vider le cache de l\'application et recharger ? Les données saisies sont conservées.', { ok: 'Vider et recharger' })) return;
    for (const cle of await caches.keys()) await caches.delete(cle);
    for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) || []) await reg.unregister();
    location.reload();
  });

  // Nouvelle entreprise cliente : code, nom, puis accès du Directeur général (affiché une seule fois)
  conteneur.querySelector('#btn-nouvelle-entreprise').addEventListener('click', async () => {
    let resultat = null;
    const v = await formulaire({
      titre: 'Nouvelle entreprise cliente',
      ok: 'Créer l\'entreprise',
      html: `
        <label class="champ"><span>Code entreprise</span><input name="code" required maxlength="20" class="saisie-code" placeholder="ex. SCCP" autocapitalize="characters"></label>
        <p class="aide">3 à 20 caractères : lettres, chiffres, tirets. C'est ce code que les employés saisiront une seule fois.</p>
        <label class="champ"><span>Raison sociale</span><input name="raisonSociale" required maxlength="100"></label>
        <div class="grille-2">
          <label class="champ"><span>Sigle</span><input name="sigle" required maxlength="24"></label>
          <label class="champ"><span>Ville, pays</span><input name="ville" maxlength="60" value="Douala, Cameroun"></label>
        </div>
        <label class="champ"><span>Votre mot de passe de maintenance</span><input type="password" name="motDePasseMaintenance" required autocomplete="current-password"></label>
        <p class="aide">Il sert à créer votre accès de maintenance dans la nouvelle entreprise (même identifiant, même mot de passe).</p>`,
      valider: async (val) => {
        try { resultat = await creerEntrepriseCliente(val); return ''; } catch (err) { return err.message; }
      },
    });
    if (!v || !resultat) return;
    await information({
      titre: 'Entreprise créée',
      html: `
        <p>Transmettez ces informations au Directeur général de <strong>${esc(v.raisonSociale)}</strong>, en main propre.
          Le mot de passe ne sera plus affiché ; il devra être changé à la première connexion.</p>
        <dl class="infos identifiants">
          <dt>Code entreprise</dt><dd><code>${esc(resultat.code)}</code></dd>
          <dt>Identifiant</dt><dd><code>${esc(resultat.identifiant)}</code></dd>
          <dt>Mot de passe</dt><dd><code class="mdp">${esc(resultat.motDePasse)}</code></dd>
        </dl>
        <p class="aide">Votre compte de maintenance fonctionne aussi dans cette entreprise (même identifiant, même mot de passe), pour régler son logo et ses couleurs.</p>
        ${resultat.surServeur ? `<p class="aide">${icone('nuage', 14)} Enregistrée sur le serveur : le code fonctionne sur tous les téléphones.</p>`
          : `<p class="message-erreur">${esc(resultat.avertissement || 'Enregistrée sur cet appareil seulement.')}</p>`}`,
    });
    rafraichir();
  });

  conteneur.querySelector('#btn-reset')?.addEventListener('click', async () => {
    if (!await confirmer('Effacer toutes les données de cet appareil et recharger la démonstration ? Les comptes reviennent à leurs mots de passe d\'origine.', { titre: 'Réinitialisation', ok: 'Réinitialiser', danger: true })) return;
    await chargerDonneesDemo();
    await auth.deconnecter();
    toast('Données de démonstration rechargées');
    allerA('#/');
  });
}
