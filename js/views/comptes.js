/**
 * views/comptes.js — Gestion des comptes utilisateurs.
 *
 * Accessible au Directeur général et au compte de maintenance (développeurs).
 * Principes de sécurité (document "Sécurité de la Version 1") :
 *   - pas d'inscription libre : seuls ces comptes créent les accès ;
 *   - un compte par personne, jamais de mot de passe partagé ;
 *   - le mot de passe donné à la création (ou après réinitialisation) est TEMPORAIRE :
 *     la personne doit le changer à sa première connexion ;
 *   - un compte est DÉSACTIVÉ (et non supprimé) quand la personne quitte l'entreprise,
 *     pour garder l'historique "qui a fait quoi".
 *   - le compte privé de maintenance (rôle "developpeur") n'est géré que par les développeurs.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { formulaire, confirmer, information } from '../ui.js';
import { esc, dateHeureFr, toast, pastille, initiales, $$ } from '../utils.js';
import { rafraichir } from '../app.js';
import * as serveur from '../serveur.js';

/** Prévient si une modification n'a pas pu être recopiée sur le serveur */
const avertir = (message) => { if (message) toast(`Serveur : ${message}`, 'info'); };

export async function afficher(conteneur) {
  const moi = auth.utilisateurCourant();
  const estDev = moi.role === 'developpeur';
  const chantiers = await store.lister('chantiers');
  const comptes = (await store.lister('utilisateurs')).sort((a, b) => a.nom.localeCompare(b.nom));
  // Le Directeur général ne voit pas et ne gère pas le compte privé de maintenance
  const visibles = comptes.filter((u) => estDev || u.role !== 'developpeur');
  // Espace concepteurs : on n'y crée que des concepteurs. Entreprises clientes : jamais de concepteur.
  const estConcepteur = moi.role === 'concepteur';
  const rolesAttribuables = Object.entries(auth.ROLES).filter(([cle]) => (estConcepteur
    ? cle === 'concepteur'
    : cle !== 'concepteur' && (estDev || cle !== 'developpeur')));
  const poles = [...new Set(Object.values(auth.ROLES).map((r) => r.pole))];

  conteneur.innerHTML = `
    <div class="barre-outils">
      <label class="recherche">${icone('recherche', 18)}<input type="search" id="recherche" placeholder="Rechercher un nom, un identifiant, une fonction" aria-label="Rechercher"></label>
      <button class="btn btn-primaire" id="btn-nouveau" type="button">${icone('plus', 18)}Nouveau compte</button>
    </div>

    <div class="tuiles tuiles-3">
      <div class="tuile"><span class="tuile-label">Comptes actifs</span><span class="tuile-valeur">${visibles.filter((u) => u.actif !== false).length}</span></div>
      <div class="tuile"><span class="tuile-label">Désactivés</span><span class="tuile-valeur">${visibles.filter((u) => u.actif === false).length}</span></div>
      <div class="tuile"><span class="tuile-label">Mot de passe à changer</span><span class="tuile-valeur">${visibles.filter((u) => u.doitChangerMdp).length}</span></div>
    </div>

    ${poles.map((pole) => {
      const membres = visibles.filter((u) => auth.ROLES[u.role]?.pole === pole);
      if (!membres.length) return '';
      return `
      <h3 class="section-titre">${esc(pole)} <span class="compteur-titre">${membres.length}</span></h3>
      <ul class="liste carte">
        ${membres.map((u) => {
          const bloque = u.bloqueJusqua && Date.now() < u.bloqueJusqua;
          return `
          <li class="element compte" data-id="${esc(u.id)}" data-recherche="${esc(`${u.nom} ${u.identifiant} ${u.fonction}`.toLowerCase())}">
            <span class="avatar ${u.actif === false ? 'avatar-inactif' : ''}">${esc(initiales(u.nom))}</span>
            <div class="element-texte">
              <strong>${esc(u.nom)}</strong>
              <span class="meta">${esc(u.fonction || auth.ROLES[u.role]?.libelle)} · <code>${esc(u.identifiant)}</code></span>
              <span class="meta">${u.derniereConnexion ? `Dernière connexion : ${dateHeureFr(u.derniereConnexion)}` : 'Jamais connecté'}</span>
            </div>
            <div class="element-fin">
              ${u.actif === false ? pastille('neutre', 'fermer', 'Désactivé') : bloque ? pastille('critique', 'cadenas', 'Bloqué') : u.doitChangerMdp ? pastille('info', 'cle', 'Mdp temporaire') : pastille('ok', 'ok', 'Actif')}
              <button class="btn-icone" data-modifier type="button" aria-label="Gérer le compte de ${esc(u.nom)}">${icone('reglages', 18)}</button>
            </div>
          </li>`;
        }).join('')}
      </ul>`;
    }).join('')}
  `;

  conteneur.querySelector('#recherche').addEventListener('input', (e) => {
    const t = e.target.value.trim().toLowerCase();
    $$('[data-recherche]', conteneur).forEach((li) => { li.hidden = t && !li.dataset.recherche.includes(t); });
  });

  /** Champs communs à la création et à la modification */
  const champs = (u) => `
    <div class="grille-2">
      <label class="champ"><span>Nom complet</span><input name="nom" required maxlength="80" value="${esc(u?.nom || '')}"></label>
      <label class="champ"><span>Fonction affichée</span><input name="fonction" required maxlength="80" value="${esc(u?.fonction || '')}" placeholder="Ex. Chef d'équipe coffreurs"></label>
    </div>
    <div class="grille-2">
      <label class="champ"><span>Identifiant de connexion</span><input name="identifiant" required maxlength="40" pattern="[a-z0-9._\\-]+" value="${esc(u?.identifiant || '')}" ${u ? 'readonly' : ''} placeholder="ex. chef.mballa"></label>
      <label class="champ"><span>Rôle (droits)</span><select name="role" required>${rolesAttribuables.map(([cle, r]) => `<option value="${cle}" ${u?.role === cle ? 'selected' : ''}>${esc(r.libelle)}</option>`).join('')}</select></label>
    </div>
    <span class="champ-titre">Chantiers (pour les rôles qui ne voient pas tous les chantiers)</span>
    <div class="liste-cases">${chantiers.map((c) => `
      <label class="case"><input type="checkbox" name="c_${esc(c.id)}" ${(u?.chantiers || []).includes(c.id) ? 'checked' : ''}><span>${esc(c.nom)}</span></label>`).join('')}</div>`;

  const lireChantiers = (v) => chantiers.filter((c) => v[`c_${c.id}`]).map((c) => c.id);

  /** Affiche UNE SEULE FOIS le mot de passe temporaire à transmettre à la personne */
  const montrerMotDePasse = (u, mdp) => information({
    titre: 'Mot de passe temporaire',
    html: `
      <p>Transmettez ces informations à <strong>${esc(u.nom)}</strong> en main propre (pas par WhatsApp).
        Le mot de passe ne sera plus affiché ensuite. Il devra être changé à la première connexion.</p>
      <dl class="infos identifiants">
        <dt>Identifiant</dt><dd><code>${esc(u.identifiant)}</code></dd>
        <dt>Mot de passe</dt><dd><code class="mdp">${esc(mdp)}</code></dd>
      </dl>`,
  });

  /* --------- Création --------- */
  conteneur.querySelector('#btn-nouveau').addEventListener('click', async () => {
    const v = await formulaire({
      titre: 'Nouveau compte', ok: 'Créer le compte', html: champs(null),
      valider: (val) => {
        const id = val.identifiant.trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,40}$/.test(id)) return 'Identifiant : 3 à 40 caractères (lettres minuscules, chiffres, point, tiret).';
        if (comptes.some((u) => u.identifiant === id)) return 'Cet identifiant est déjà utilisé.';
        return '';
      },
    });
    if (!v) return;
    const mdp = auth.motDePasseTemporaire();
    const u = await store.enregistrer('utilisateurs', {
      identifiant: v.identifiant.trim().toLowerCase(), nom: v.nom.trim(), fonction: v.fonction.trim(), role: v.role,
      chantiers: lireChantiers(v), actif: true, doitChangerMdp: true, mdp: await auth.preparerMotDePasse(mdp),
    }, `Compte créé : ${v.nom} (${auth.ROLES[v.role].libelle})`);
    // Le compte est aussi créé sur le serveur (connexion depuis n'importe quel téléphone, messagerie)
    try {
      await serveur.gererComptes('creer_compte', { compte: { local_id: u.id, identifiant: u.identifiant, nom: u.nom, fonction: u.fonction, role: u.role, chantiers: u.chantiers }, motDePasse: mdp });
    } catch (err) { avertir(err.message); }
    await montrerMotDePasse(u, mdp);
    rafraichir();
  });

  /* --------- Gestion d'un compte --------- */
  $$('[data-modifier]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const u = comptes.find((x) => x.id === b.closest('[data-id]').dataset.id);
    const soiMeme = u.id === moi.id;
    const bloque = u.bloqueJusqua && Date.now() < u.bloqueJusqua;
    let action = 'enregistrer';

    const v = await formulaire({
      titre: u.nom, ok: 'Enregistrer',
      html: `${champs(u)}
        <div class="actions-secondaires">
          <button type="button" class="btn btn-secondaire btn-petit" data-act="reinit">${icone('cle', 16)}Réinitialiser le mot de passe</button>
          ${bloque ? `<button type="button" class="btn btn-secondaire btn-petit" data-act="debloquer">${icone('cadenas', 16)}Débloquer</button>` : ''}
          ${soiMeme ? '' : `<button type="button" class="btn ${u.actif === false ? 'btn-secondaire' : 'btn-danger-doux'} btn-petit" data-act="activer">${icone(u.actif === false ? 'ok' : 'fermer', 16)}${u.actif === false ? 'Réactiver' : 'Désactiver'} le compte</button>`}
        </div>`,
      apresOuverture: (dlg) => {
        // Les boutons secondaires valident la fenêtre avec une action particulière
        dlg.querySelectorAll('[data-act]').forEach((btn) => btn.addEventListener('click', () => {
          action = btn.dataset.act;
          dlg.querySelector('form').requestSubmit();
        }));
      },
    });
    if (!v) return;

    if (action === 'reinit') {
      if (!await confirmer(`Générer un nouveau mot de passe temporaire pour ${u.nom} ? L'ancien ne fonctionnera plus.`, { ok: 'Réinitialiser' })) return;
      const mdp = auth.motDePasseTemporaire();
      await store.enregistrer('utilisateurs', { ...u, mdp: await auth.preparerMotDePasse(mdp), doitChangerMdp: true, jetonSession: null, tentativesEchouees: 0, bloqueJusqua: null },
        `Mot de passe réinitialisé : ${u.nom}`);
      try { await serveur.gererComptes('reinit_mdp', { local_id: u.id, motDePasse: mdp }); } catch (err) { avertir(err.message); }
      await montrerMotDePasse(u, mdp);
    } else if (action === 'debloquer') {
      await store.enregistrer('utilisateurs', { ...u, tentativesEchouees: 0, bloqueJusqua: null }, `Compte débloqué : ${u.nom}`);
      toast('Compte débloqué');
    } else if (action === 'activer') {
      const activer = u.actif === false;
      if (!activer && !await confirmer(`Désactiver le compte de ${u.nom} ? La personne ne pourra plus se connecter. Son historique est conservé.`, { ok: 'Désactiver', danger: true })) return;
      await store.enregistrer('utilisateurs', { ...u, actif: activer, jetonSession: null }, `Compte ${activer ? 'réactivé' : 'désactivé'} : ${u.nom}`);
      avertir(await serveur.synchroniserCompte({ ...u, actif: activer }));
      toast(activer ? 'Compte réactivé' : 'Compte désactivé', 'info');
    } else {
      if (soiMeme && v.role !== u.role) { toast('Vous ne pouvez pas changer votre propre rôle', 'erreur'); return; }
      const modifie = await store.enregistrer('utilisateurs', { ...u, nom: v.nom.trim(), fonction: v.fonction.trim(), role: v.role, chantiers: lireChantiers(v) },
        `Compte modifié : ${v.nom}`);
      avertir(await serveur.synchroniserCompte(modifie));
      if (soiMeme) await auth.rechargerUtilisateur();
      toast('Compte enregistré');
    }
    rafraichir();
  }));
}
