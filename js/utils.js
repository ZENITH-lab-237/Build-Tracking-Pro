/**
 * utils.js — Petites fonctions utiles partout dans l'application.
 *
 * Aucune de ces fonctions ne touche à la base de données :
 * elles formatent, calculent ou affichent des messages.
 */

import { icone } from './icones.js';

/**
 * Protège un texte avant de l'insérer dans la page (sécurité).
 * Sans cela, un texte saisi comme "<script>..." pourrait être exécuté
 * par le navigateur (faille appelée XSS).
 * RÈGLE : tout texte venant d'un utilisateur doit passer par esc().
 */
export function esc(valeur) {
  return String(valeur ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Formate un montant en francs CFA : 1250000 -> "1 250 000 FCFA" */
export function fcfa(montant) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(montant || 0)) + ' FCFA';
}

/** Version courte pour les tuiles : 12 500 000 -> "12,5 M FCFA" */
export function fcfaCourt(montant) {
  const m = Math.round(montant || 0);
  if (Math.abs(m) >= 1e9) return (m / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Md FCFA';
  if (Math.abs(m) >= 1e6) return (m / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M FCFA';
  return fcfa(m);
}

/** Formate un nombre simple (quantités) : 1250.5 -> "1 250,5" */
export function nombre(n) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n || 0);
}

/**
 * Crée un identifiant unique, par exemple "dep_lq3k9x2ab".
 * Le préfixe aide à reconnaître le type de document en lisant les données.
 */
export function nouvelId(prefixe) {
  return `${prefixe}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** Date du jour au format AAAA-MM-JJ (format attendu par les champs <input type="date">) */
export function aujourdhui() {
  const d = new Date();
  // On corrige le décalage horaire pour obtenir la date locale (et non la date UTC)
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

/** Décale une date AAAA-MM-JJ de n jours (n peut être négatif) */
export function decalerJours(dateIso, n) {
  const d = new Date(dateIso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Affiche une date lisible : "2026-11-29" -> "29/11/2026" */
export function dateFr(iso) {
  if (!iso) return '—';
  const [a, m, j] = iso.slice(0, 10).split('-');
  return `${j}/${m}/${a}`;
}

/** Affiche une date et une heure lisibles à partir d'un horodatage ISO complet */
export function dateHeureFr(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

/** Calcule un pourcentage sans risque de division par zéro */
export function pourcent(partie, total) {
  if (!total) return 0;
  return Math.round((partie / total) * 100);
}

/**
 * Donne le niveau d'alerte d'une consommation de budget.
 * Seuils (à valider avec SCCP) : 80 % = attention, 100 % = dépassé.
 * Retourne un objet utilisable pour l'affichage : classe CSS, icône et texte.
 * La couleur n'est jamais seule : il y a toujours une icône et un mot.
 */
export function niveauBudget(pct) {
  if (pct >= 100) return { classe: 'critique', icone: 'critique', texte: 'Dépassé' };
  if (pct >= 80) return { classe: 'attention', icone: 'alerte', texte: 'Attention' };
  return { classe: 'ok', icone: 'ok', texte: 'Normal' };
}

/**
 * Pastille d'état prête à afficher : icône + texte (jamais la couleur seule).
 *   classe : 'ok' | 'attention' | 'critique' | 'info' | 'neutre'
 */
export function pastille(classe, nomIcone, texte) {
  return `<span class="pastille pastille-${classe}">${icone(nomIcone, 15)}${esc(texte)}</span>`;
}

/** Initiales d'un nom, pour les avatars : "Paul Nkoulou" -> "PN" */
export function initiales(nom) {
  return String(nom || '?').split(/[\s-]+/).filter(Boolean).slice(0, 2).map((m) => m[0].toUpperCase()).join('');
}

/** Raccourci pour sélectionner un élément de la page */
export function $(selecteur, parent = document) {
  return parent.querySelector(selecteur);
}

/** Raccourci pour sélectionner plusieurs éléments */
export function $$(selecteur, parent = document) {
  return [...parent.querySelectorAll(selecteur)];
}

/**
 * Affiche un petit message temporaire en bas de l'écran.
 * type : 'ok' (vert), 'erreur' (rouge) ou 'info' (bleu)
 */
export function toast(message, type = 'ok') {
  const zone = document.getElementById('toasts');
  if (!zone) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'erreur' ? 'alert' : 'status');
  el.innerHTML = icone({ ok: 'ok', erreur: 'critique', info: 'info' }[type] || 'info', 18);
  const texte = document.createElement('span');
  texte.textContent = message; // textContent : aucun risque XSS
  el.appendChild(texte);
  zone.appendChild(el);
  // Pas plus de 3 messages à la fois
  while (zone.children.length > 3) zone.firstElementChild.remove();
  setTimeout(() => { el.classList.add('sortie'); setTimeout(() => el.remove(), 250); }, 3500);
}

/**
 * Lit toutes les valeurs d'un formulaire et les renvoie sous forme d'objet.
 * Exemple : <input name="montant"> devient { montant: "15000" }.
 */
export function lireFormulaire(form) {
  return Object.fromEntries(new FormData(form).entries());
}

/** Construit les <option> d'une liste déroulante */
export function options(liste, valeurChoisie, champValeur = 'id', champTexte = 'nom') {
  return liste
    .map((el) => `<option value="${esc(el[champValeur])}" ${el[champValeur] === valeurChoisie ? 'selected' : ''}>${esc(el[champTexte])}</option>`)
    .join('');
}

/**
 * Phrase à afficher pour une erreur renvoyée par le serveur (audit 0.20, « erreurs détaillées coupées »).
 * Nos fonctions serveur refusent avec des phrases écrites EXPRÈS pour les utilisateurs (« Montant au-dessus
 * de votre seuil... ») : elles sont montrées telles quelles. Les messages TECHNIQUES de la base (noms de
 * tables, de colonnes, de contraintes, extraits de requêtes) ne sont jamais affichés : phrase simple à la place.
 */
const TECHNIQUE = /relation|violates|constraint|column|table|function|syntax|null value|duplicate key|invalid input|permission denied|row-level|schema|operator|JSON|uuid|PGRST|postgres/i;
export function messageServeur(error, parDefaut = 'Opération refusée par le serveur.') {
  const code = String(error?.code || '');
  const m = String(error?.message || '');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Serveur injoignable : vérifiez la connexion.';
  if (['P0001', '42501', '22023', '23514', '23503'].includes(code) && m && m.length <= 300 && !TECHNIQUE.test(m)) return m;
  if (code === '42501' || /row-level security|permission denied/i.test(m)) return 'Action non autorisée pour votre rôle.';
  if (code === '23505' || /duplicate key/i.test(m)) return 'Cet élément existe déjà.';
  if (['23514', '22023', '22P02', '23502', '23503'].includes(code)) return 'Données refusées par le serveur (valeur non permise).';
  return parDefaut;
}
