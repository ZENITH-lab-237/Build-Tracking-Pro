/**
 * views/plateforme.js — Espace CONCEPTEURS : gestion des entreprises clientes.
 *
 * Accessible uniquement avec le code spécial des concepteurs + un compte "concepteur".
 * On y voit toutes les entreprises clientes, regroupées par GROUPE (maison mère + filiales),
 * avec leurs chiffres d'utilisation, et on peut :
 *   - créer une entreprise (éventuellement comme filiale d'une maison mère) ;
 *   - relier une entreprise à une maison mère, ou retirer ce lien ;
 *   - suspendre / réactiver une entreprise ;
 *   - redonner un mot de passe temporaire à son Directeur général.
 * Accès support (v0.8) : pour intervenir DANS une entreprise cliente, le concepteur demande un accès
 * que le DG de l'entreprise accorde (durée limitée, journalisé). Plus de compte « maintenance ».
 * Section « Sécurité » (v0.7) : journal des connexions et actions des concepteurs, et
 * réinitialisation de la double authentification d'un collègue (téléphone perdu).
 * Relier des entreprises crée automatiquement la discussion « Direction du groupe »
 * (DG, DAF et directeurs techniques de la maison mère et des filiales).
 */

import * as ec from '../entreprises-clientes.js';
import * as support from '../support.js';
import { estConnecte, journalSecurite, monProfil } from '../serveur.js';
import { utilisateurCourant } from '../auth.js';
import { icone } from '../icones.js';
import { formulaire, confirmer, information } from '../ui.js';
import { esc, dateHeureFr, dateFr, toast, pastille, nombre, $$ } from '../utils.js';
import { rafraichir, etatVide } from '../app.js';

/** Libellés lisibles des événements du journal de sécurité */
const LIBELLES_JOURNAL = {
  connexion: 'connexion (double authentification)',
  nouvel_appareil: '⚠ connexion depuis un NOUVEL appareil',
  creer_entreprise: 'création d\'entreprise',
  lier_filiale: 'lien de filiale',
  suspendre_entreprise: 'entreprise suspendue',
  reactiver_entreprise: 'entreprise réactivée',
  reinit_dg: 'nouvel accès DG',
  reinit_mfa: 'double authentification réinitialisée',
  creer_compte: 'nouveau compte concepteur',
  // Noms utilisés depuis la version 0.8
  'entreprise.creation': 'création d\'entreprise',
  'entreprise.lien_filiale': 'lien de filiale',
  'entreprise.suspension': 'entreprise suspendue',
  'entreprise.reactivation': 'entreprise réactivée',
  'entreprise.reinit_dg': 'nouvel accès DG',
  'compte.creation': 'nouveau compte concepteur',
  'compte.reinit_mdp': 'mot de passe réinitialisé',
  'support.reinit_mdp': 'mot de passe réinitialisé (accès support)',
};

/** Résume l'appareil (navigateur, système, adresse IP) à partir de sa description technique */
function resumerAppareil(texte) {
  const systeme = /Android/i.test(texte) ? 'Android' : /iPhone|iPad/i.test(texte) ? 'iPhone' : /Windows/i.test(texte) ? 'Windows'
    : /Mac OS/i.test(texte) ? 'Mac' : /Linux/i.test(texte) ? 'Linux' : 'appareil inconnu';
  const navigateur = /Edg\//.test(texte) ? 'Edge' : /Chrome\//.test(texte) ? 'Chrome' : /Firefox\//.test(texte) ? 'Firefox' : /Safari\//.test(texte) ? 'Safari' : '';
  const ip = texte.match(/^(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:]+)/i)?.[1];
  return [navigateur, systeme, ip ? `IP ${ip}` : ''].filter(Boolean).join(' · ');
}

/**
 * Fenêtre du support (accès accordé par le DG) : comptes de l'entreprise, et nouveau mot de passe
 * temporaire pour un employé qui l'a oublié. Chaque action est journalisée chez l'entreprise.
 */
async function ouvrirSupport(e) {
  const comptes = await support.comptesEntreprise(e.code);
  let choisi = '';
  await formulaire({
    titre: `Support : ${e.raison_sociale}`, ok: 'Fermer', annuler: false,
    html: `<p class="aide">Accès accordé par le Directeur général. Vos actions sont inscrites dans son journal.</p>
      <div class="liste-concepteurs">
        ${comptes.map((c) => `<div class="ent-ligne" data-local="${esc(c.local_id)}">
          <div class="element-texte"><strong>${esc(c.nom)}</strong><span class="meta"><code>${esc(c.identifiant)}</code> · ${esc(c.fonction || c.role)}${c.actif ? '' : ' · désactivé'}</span></div>
          <button type="button" class="btn btn-fantome btn-petit" data-reinit>${icone('cle', 16)}Nouveau mot de passe</button>
        </div>`).join('')}
      </div>`,
    apresOuverture: (dlg) => dlg.querySelectorAll('[data-reinit]').forEach((x) => x.addEventListener('click', () => {
      choisi = x.closest('[data-local]').dataset.local;
      dlg.querySelector('form').requestSubmit();
    })),
  });
  if (!choisi) return;
  const c = comptes.find((x) => x.local_id === choisi);
  if (!await confirmer(`Donner un nouveau mot de passe temporaire à ${c.nom} ?`, { ok: 'Générer' })) return;
  try {
    const mdp = await support.reinitialiserParSupport(e.code, choisi);
    await information({
      titre: 'Nouveau mot de passe temporaire',
      html: `<dl class="infos identifiants"><dt>Code entreprise</dt><dd><code>${esc(e.code)}</code></dd>
        <dt>Identifiant</dt><dd><code>${esc(c.identifiant)}</code></dd><dt>Mot de passe</dt><dd><code class="mdp">${esc(mdp)}</code></dd></dl>
        <p class="aide">À transmettre à la personne par un moyen sûr. Il devra être changé à la première connexion.</p>`,
    });
  } catch (err) { toast(err.message, 'erreur'); }
}

/** Monogramme d'une entreprise (initiales du sigle) */
const mono = (sigle) => esc(String(sigle || '?').split(/\s+/).map((m) => m[0]).join('').slice(0, 3).toUpperCase());

export async function afficher(conteneur) {
  if (!estConnecte()) {
    conteneur.innerHTML = etatVide('horsLigne', 'Connexion au serveur nécessaire', 'La gestion des entreprises clientes se fait en ligne. Vérifiez le réseau puis rechargez.');
    return;
  }
  let toutes; let journal = []; let concepteurs = [];
  try {
    [toutes, journal, concepteurs] = await Promise.all([
      ec.listerEntreprises(), journalSecurite(25).catch(() => []), ec.listerConcepteurs().catch(() => []),
    ]);
  } catch (err) {
    conteneur.innerHTML = etatVide('critique', 'Lecture impossible', esc(err.message));
    return;
  }
  const clientes = toutes.filter((e) => e.type === 'client');
  const meres = clientes.filter((e) => !e.parent_code);
  const filialesDe = (code) => clientes.filter((e) => e.parent_code === code);
  const nbFiliales = clientes.filter((e) => e.parent_code).length;
  const comptes = clientes.reduce((t, e) => t + Number(e.nb_comptes), 0);
  const messages = clientes.reduce((t, e) => t + Number(e.nb_messages), 0);

  const ligne = (e, filiale = false) => `
    <div class="ent-ligne ${filiale ? 'ent-filiale' : ''} ${e.actif ? '' : 'ent-suspendue'}" data-code="${esc(e.code)}">
      <span class="ent-mono">${mono(e.sigle)}</span>
      <div class="element-texte">
        <strong>${esc(e.raison_sociale)}</strong>
        <span class="meta">Code <code>${esc(e.code)}</code> · ${nombre(e.nb_comptes)} compte(s) · ${nombre(e.nb_messages)} message(s)
          · ${e.derniere_activite ? `active le ${dateFr(e.derniere_activite)}` : `créée le ${dateFr(e.cree_le)}`}</span>
      </div>
      <div class="element-fin">
        ${e.actif ? (filiale ? pastille('info', 'entreprise', 'Filiale') : pastille('ok', 'ok', 'Active')) : pastille('neutre', 'cadenas', 'Suspendue')}
        <button class="btn-icone" data-gerer type="button" aria-label="Gérer ${esc(e.raison_sociale)}">${icone('reglages', 18)}</button>
      </div>
    </div>`;

  conteneur.innerHTML = `
    <section class="une">
      <div>
        <p class="surtitre">Espace concepteurs · indépendant des entreprises clientes</p>
        <h2>${clientes.length} entreprise${clientes.length > 1 ? 's' : ''} cliente${clientes.length > 1 ? 's' : ''}${nbFiliales ? `, dont ${nbFiliales} filiale${nbFiliales > 1 ? 's' : ''}` : ''}</h2>
      </div>
      <button class="btn btn-primaire" id="btn-nouvelle" type="button">${icone('plus', 18)}Nouvelle entreprise</button>
    </section>

    <div class="tuiles">
      <div class="tuile"><span class="tuile-label">Entreprises actives</span><span class="tuile-valeur">${clientes.filter((e) => e.actif).length}</span><span class="tuile-detail">${clientes.filter((e) => !e.actif).length} suspendue(s)</span></div>
      <div class="tuile"><span class="tuile-label">Groupes</span><span class="tuile-valeur">${meres.filter((m) => filialesDe(m.code).length).length}</span><span class="tuile-detail">${nbFiliales} filiale(s) reliée(s)</span></div>
      <div class="tuile"><span class="tuile-label">Comptes</span><span class="tuile-valeur">${nombre(comptes)}</span><span class="tuile-detail">toutes entreprises</span></div>
      <div class="tuile"><span class="tuile-label">Messages échangés</span><span class="tuile-valeur">${nombre(messages)}</span><span class="tuile-detail">messagerie</span></div>
    </div>

    <h3 class="section-titre">Entreprises et groupes</h3>
    <div class="liste-groupes">
      ${meres.map((m) => `
        <article class="carte groupe-carte">
          ${ligne(m)}
          ${filialesDe(m.code).map((f) => ligne(f, true)).join('')}
        </article>`).join('') || etatVide('entreprise', 'Aucune entreprise cliente', 'Créez la première avec « Nouvelle entreprise ».')}
    </div>

    <h3 class="section-titre">${icone('bouclier', 18)} Sécurité de l'espace concepteurs</h3>
    <div class="grille-formulaire">
      <section class="carte">
        <h3>Concepteurs</h3>
        <p class="aide">Connexion : mot de passe + code à 6 chiffres (double authentification), en ligne uniquement.
          Déconnexion automatique après 10 minutes sans activité.</p>
        <div class="liste-concepteurs">
          ${concepteurs.map((c) => `
            <div class="ent-ligne" data-concepteur="${esc(c.local_id)}">
              <span class="ent-mono">${esc(c.identifiant.slice(0, 3).toUpperCase())}</span>
              <div class="element-texte"><strong>${esc(c.nom)}</strong><span class="meta"><code>${esc(c.identifiant)}</code>${c.local_id === utilisateurCourant()?.id ? ' · vous' : ''}</span></div>
              ${c.local_id === utilisateurCourant()?.id ? '' : `<button type="button" class="btn btn-fantome btn-petit" data-reinit-mfa>${icone('synchro', 16)}Réinitialiser sa double authentification</button>`}
            </div>`).join('')}
        </div>
      </section>
      <section class="carte">
        <h3>Journal de sécurité</h3>
        ${journal.length ? `<ul class="journal-securite">
          ${journal.map((j) => `<li class="js-${esc(j.evenement)}">
            <span class="js-date">${dateHeureFr(j.date)}</span>
            <span><strong>${esc(j.identifiant)}</strong> · ${esc(LIBELLES_JOURNAL[j.evenement] || j.evenement)}${j.detail && j.evenement !== 'connexion' ? ` — ${esc(j.detail)}` : ''}</span>
            ${j.appareil ? `<span class="meta">${esc(resumerAppareil(j.appareil))}</span>` : ''}
          </li>`).join('')}
        </ul>` : '<p class="aide">Aucun événement pour l\'instant.</p>'}
      </section>
    </div>

    <div class="bandeau-info">
      ${icone('info', 18)}
      <span>Pour intervenir dans une entreprise (comptes, mots de passe) : bouton ${icone('reglages', 14)} de l'entreprise →
        « Demander un accès support ». Son Directeur général l'accorde depuis son écran « Comptes », pour une durée limitée.</span>
    </div>
  `;

  /* ---------- Nouvelle entreprise ---------- */
  conteneur.querySelector('#btn-nouvelle').addEventListener('click', async () => {
    let resultat = null;
    const v = await formulaire({
      titre: 'Nouvelle entreprise cliente',
      ok: 'Créer l\'entreprise',
      html: `
        <label class="champ"><span>Code entreprise</span><input name="code" required maxlength="20" class="saisie-code" placeholder="ex. SCCP" autocapitalize="characters"></label>
        <p class="aide">3 à 20 caractères (lettres, chiffres, tirets). Les employés le saisiront une seule fois.</p>
        <label class="champ"><span>Raison sociale</span><input name="raisonSociale" required maxlength="100"></label>
        <label class="champ"><span>Sigle</span><input name="sigle" required maxlength="24"></label>
        <label class="champ"><span>Maison mère (facultatif)</span>
          <select name="parentCode"><option value="">Aucune : entreprise indépendante ou maison mère</option>
            ${meres.filter((m) => m.actif).map((m) => `<option value="${esc(m.code)}">${esc(m.raison_sociale)} (${esc(m.code)})</option>`).join('')}
          </select></label>
        <p class="aide">Seul le compte du Directeur général est créé. Pour intervenir ensuite dans l'entreprise,
          demandez-lui un accès support (aucun accès permanent des concepteurs).</p>`,
      valider: async (val) => {
        try { resultat = await ec.creerEntrepriseCliente(val); return ''; } catch (err) { return err.message; }
      },
    });
    if (!v || !resultat) return;
    await information({
      titre: 'Entreprise créée',
      html: `
        <p>Transmettez ces informations au Directeur général de <strong>${esc(v.raisonSociale)}</strong>, en main propre.
          Le mot de passe ne sera plus affiché ; il devra être changé à la première connexion, sur n'importe quel téléphone.</p>
        <dl class="infos identifiants">
          <dt>Code entreprise</dt><dd><code>${esc(resultat.code)}</code></dd>
          <dt>Identifiant</dt><dd><code>dg</code></dd>
          <dt>Mot de passe</dt><dd><code class="mdp">${esc(resultat.motDePasse)}</code></dd>
        </dl>
        ${v.parentCode ? `<p class="aide">${icone('entreprise', 14)} Filiale de <code>${esc(v.parentCode)}</code> : la discussion « Direction du groupe » est disponible.</p>` : ''}`,
    });
    rafraichir();
  });

  /* ---------- Réinitialiser la double authentification d'un collègue ---------- */
  $$('[data-reinit-mfa]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const c = concepteurs.find((x) => x.local_id === b.closest('[data-concepteur]').dataset.concepteur);
    if (!await confirmer(`Réinitialiser la double authentification de ${c.nom} ? À sa prochaine connexion, il devra scanner un nouveau QR code. À faire seulement si son téléphone est perdu ou changé, après avoir vérifié son identité par un autre moyen (appel, en personne).`, { ok: 'Réinitialiser', danger: true })) return;
    try {
      await ec.reinitialiserDoubleAuth(c.local_id);
      toast('Double authentification réinitialisée', 'info');
      rafraichir();
    } catch (err) { toast(err.message, 'erreur'); }
  }));

  /* ---------- Gérer une entreprise ---------- */
  $$('[data-gerer]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const e = clientes.find((x) => x.code === b.closest('[data-code]').dataset.code);
    const aDesFiliales = filialesDe(e.code).length > 0;
    // Mes demandes / accès support pour cette entreprise
    const mesAcces = (await support.listerAcces({ entreprise: e.code }).catch(() => []))
      .filter((a) => a.concepteur === monProfil()?.user_id);
    const accesActif = mesAcces.find((a) => a.actif);
    const demandeEnCours = mesAcces.find((a) => a.statut === 'demande');
    let action = '';
    let accesChoisi = '';
    await formulaire({
      titre: e.raison_sociale,
      ok: 'Fermer', annuler: false,
      html: `
        <dl class="infos">
          <dt>Code</dt><dd><code>${esc(e.code)}</code></dd>
          <dt>Créée le</dt><dd>${dateHeureFr(e.cree_le)}</dd>
          <dt>Groupe</dt><dd>${e.parent_code ? `Filiale de <code>${esc(e.parent_code)}</code>` : aDesFiliales ? `Maison mère de ${filialesDe(e.code).length} filiale(s)` : 'Entreprise indépendante'}</dd>
        </dl>
        <div class="actions-secondaires">
          ${e.parent_code ? `<button type="button" class="btn btn-secondaire btn-petit" data-act="delier">${icone('fermer', 16)}Retirer de son groupe</button>`
            : !aDesFiliales ? `<button type="button" class="btn btn-secondaire btn-petit" data-act="lier">${icone('entreprise', 16)}Relier à une maison mère</button>` : ''}
          <button type="button" class="btn btn-secondaire btn-petit" data-act="dg">${icone('cle', 16)}Nouvel accès pour le DG</button>
          <button type="button" class="btn ${e.actif ? 'btn-danger-doux' : 'btn-secondaire'} btn-petit" data-act="activer">${icone(e.actif ? 'cadenas' : 'ok', 16)}${e.actif ? 'Suspendre' : 'Réactiver'}</button>
        </div>
        <h4 class="sous-titre-dialogue">${icone('bouclier', 16)} Accès support</h4>
        ${accesActif ? `<p class="aide">Accès accordé par le DG jusqu'au <strong>${dateHeureFr(accesActif.expire_le)}</strong>.</p>
            <div class="actions-secondaires">
              <button type="button" class="btn btn-primaire btn-petit" data-act="support">${icone('utilisateurs', 16)}Ouvrir le support</button>
              <button type="button" class="btn btn-secondaire btn-petit" data-act="fin-support" data-id="${esc(accesActif.id)}">J'ai terminé</button>
            </div>`
          : demandeEnCours ? `<p class="aide">Demande envoyée le ${dateHeureFr(demandeEnCours.demande_le)} : en attente de la décision du DG.</p>
            <button type="button" class="btn btn-secondaire btn-petit" data-act="fin-support" data-id="${esc(demandeEnCours.id)}">Annuler la demande</button>`
          : `<p class="aide">Aucun accès. Le DG de l'entreprise doit accorder votre demande.</p>
            <button type="button" class="btn btn-secondaire btn-petit" data-act="demande-support">${icone('cle', 16)}Demander un accès support</button>`}`,
      apresOuverture: (dlg) => dlg.querySelectorAll('[data-act]').forEach((x) => x.addEventListener('click', () => {
        action = x.dataset.act;
        accesChoisi = x.dataset.id || '';
        dlg.querySelector('form').requestSubmit();
      })),
    });

    try {
      if (action === 'lier') {
        const choix = await formulaire({
          titre: `Maison mère de ${e.raison_sociale}`, ok: 'Relier',
          html: `<label class="champ"><span>Maison mère</span><select name="parentCode" required>
            ${meres.filter((m) => m.code !== e.code && m.actif).map((m) => `<option value="${esc(m.code)}">${esc(m.raison_sociale)} (${esc(m.code)})</option>`).join('')}
          </select></label>
          <p class="aide">Les DG, DAF et directeurs techniques des deux entreprises partageront la discussion « Direction du groupe ».</p>`,
        });
        if (!choix) return;
        await ec.lierFiliale(e.code, choix.parentCode);
        toast(`${e.sigle} est maintenant une filiale de ${choix.parentCode}`);
      } else if (action === 'delier') {
        if (!await confirmer(`Retirer ${e.raison_sociale} du groupe de ${e.parent_code} ?`, { ok: 'Retirer' })) return;
        await ec.lierFiliale(e.code, null);
        toast('Lien retiré');
      } else if (action === 'activer') {
        if (e.actif && !await confirmer(`Suspendre ${e.raison_sociale} ? Ses employés ne pourront plus utiliser le serveur (messagerie, connexion depuis un nouveau téléphone).`, { ok: 'Suspendre', danger: true })) return;
        await ec.activerEntreprise(e.code, !e.actif);
        toast(e.actif ? 'Entreprise suspendue' : 'Entreprise réactivée', 'info');
      } else if (action === 'demande-support') {
        const v = await formulaire({
          titre: `Accès support : ${e.raison_sociale}`, ok: 'Envoyer la demande',
          html: `<label class="champ"><span>Motif (lu par le DG)</span><input name="motif" required minlength="5" maxlength="300" placeholder="ex. Réinitialiser le mot de passe du chef de chantier"></label>
            <label class="champ"><span>Durée souhaitée</span><select name="heures">
              ${[2, 8, 24, 48, 72].map((h) => `<option value="${h}" ${h === 24 ? 'selected' : ''}>${h} heures</option>`).join('')}</select></label>`,
        });
        if (!v) return;
        await support.demanderAcces(e.code, v.motif, Number(v.heures));
        toast('Demande envoyée au Directeur général', 'info');
      } else if (action === 'fin-support') {
        await support.retirerAcces(accesChoisi);
        toast('Accès support terminé', 'info');
      } else if (action === 'support') {
        await ouvrirSupport(e);
        return;
      } else if (action === 'dg') {
        if (!await confirmer(`Donner un nouveau mot de passe temporaire au Directeur général de ${e.raison_sociale} ?`, { ok: 'Générer' })) return;
        const mdp = await ec.reinitialiserDg(e.code);
        await information({
          titre: 'Nouvel accès du Directeur général',
          html: `<dl class="infos identifiants"><dt>Code entreprise</dt><dd><code>${esc(e.code)}</code></dd>
            <dt>Identifiant</dt><dd><code>dg</code></dd><dt>Mot de passe</dt><dd><code class="mdp">${esc(mdp)}</code></dd></dl>
            <p class="aide">À changer à la première connexion.</p>`,
        });
      } else return;
      rafraichir();
    } catch (err) {
      toast(err.message, 'erreur');
    }
  }));
}
