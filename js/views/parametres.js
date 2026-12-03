/**
 * views/parametres.js — "Mon compte" (menu "Plus" sur téléphone).
 *
 * Contient : le profil de la personne connectée, le changement de mot de passe,
 * l'accès aux autres écrans, la synchronisation, le thème d'affichage et la déconnexion.
 */

import * as auth from '../auth.js';
import { nombreEnAttente, synchroniser, simulerHorsLigne, simulationActive, estEnLigne, oublierSynchro } from '../sync.js';
import { effacerDonneesLocales } from '../db.js';
import { entreprise } from '../entreprise.js';
import { VERSION_APP } from '../version.js';
import { icone } from '../icones.js';
import { formulaire } from '../ui.js';
import { esc, toast, initiales, dateHeureFr } from '../utils.js';
import { rafraichir, allerA, entreesMenu, appliquerTheme, changerEntreprise } from '../app.js';
import { codeCourant } from '../plateforme.js';
import { confirmer } from '../ui.js';
import * as serveur from '../serveur.js';
import * as rapide from '../deverrouillage.js';

export async function afficher(conteneur) {
  const u = auth.utilisateurCourant();
  const attente = await nombreEnAttente();
  const theme = localStorage.getItem('btp_theme') || 'auto';
  const obligatoire = serveur.ROLES_DOUBLE_AUTH_OBLIGATOIRE.includes(u.role);

  conteneur.innerHTML = `
    <section class="carte profil-carte">
      <span class="avatar avatar-grand">${esc(initiales(u.nom))}</span>
      <div>
        <h2>${esc(u.nom)}</h2>
        <p class="meta">${esc(u.fonction || auth.ROLES[u.role]?.libelle)} · ${esc(entreprise().sigle)}</p>
        <p class="meta">Code entreprise : <code>${esc(codeCourant())}</code> · Identifiant : <code>${esc(u.identifiant)}</code>${u.mdpModifieLe ? ` · mot de passe changé le ${dateHeureFr(u.mdpModifieLe)}` : ''}</p>
        ${u.role === 'concepteur' ? `<p class="meta">${icone('bouclier', 14)} Double authentification <strong>activée</strong> · déconnexion après 10 min d'inactivité</p>` : ''}
      </div>
      <div class="profil-actions">
        <button class="btn btn-secondaire" id="btn-mdp" type="button">${icone('cle', 18)}Changer mon mot de passe</button>
        <button class="btn btn-danger-doux" id="btn-deconnexion" type="button">${icone('sortie', 18)}Se déconnecter</button>
        ${rapide.methodeActive(u) ? `<button class="btn btn-fantome" id="btn-deconnexion-complete" type="button"
          title="Le mot de passe sera redemandé et les données retirées de ce téléphone">${icone('cadenas', 18)}Déconnexion complète</button>` : ''}
        <button class="btn btn-fantome" id="btn-changer-entreprise" type="button">${icone('entreprise', 18)}Changer d'entreprise</button>
      </div>
    </section>

    <div class="grille-formulaire">
      <nav class="carte liens-menu" aria-label="Tous les écrans">
        <h3>Écrans</h3>
        ${entreesMenu().map((m) => `<a href="#/${m.chemin}">${icone(m.icone)}<span>${esc(m.texte)}</span>${icone('droite', 18)}</a>`).join('')}
      </nav>

      <div>
        <section class="carte">
          <h3>${icone('bouclier', 18)} Sécurité du compte</h3>
          <dl class="infos">
            <dt>Double authentification</dt>
            <dd>${serveur.doubleAuthActivee() || obligatoire ? '<strong class="texte-ok">Activée</strong>' : 'Désactivée'}${obligatoire ? ' (obligatoire pour ce compte)' : ''}</dd>
          </dl>
          <p class="aide">En plus du mot de passe, un code à 6 chiffres affiché par une application de votre téléphone
            (Google Authenticator, Microsoft Authenticator…) est demandé à la connexion. Recommandé pour la direction et la comptabilité.</p>
          ${obligatoire ? '' : !serveur.estConnecte() ? '<p class="aide">Connexion au serveur nécessaire pour la modifier.</p>'
            : serveur.doubleAuthActivee()
              ? `<button class="btn btn-secondaire btn-petit" id="btn-mfa-off" type="button">${icone('cadenas', 16)}Désactiver</button>`
              : `<button class="btn btn-primaire btn-petit" id="btn-mfa-on" type="button">${icone('bouclier', 16)}Activer la double authentification</button>`}
        </section>

        <section class="carte" id="carte-rapide">
          <h3>${icone('cle', 18)} Connexion rapide sur cet appareil</h3>
          ${rapide.permise(u) ? `
            <p class="aide">Après une connexion avec votre mot de passe, choisissez comment rouvrir l'application sur CE téléphone.
              Elle se verrouille après 30 minutes sans activité. Le mot de passe reste toujours possible et est redemandé
              au moins tous les 7 jours et après « Se déconnecter ».</p>
            <div class="choix-methodes" role="radiogroup" aria-label="Méthode de connexion rapide">
              ${Object.entries(rapide.METHODES).map(([v, t]) => `
                <label class="case"><input type="radio" name="methode-rapide" value="${v}" ${(rapide.methodeActive(u) || 'mdp') === v ? 'checked' : ''}
                  ${v === 'code' && !serveur.doubleAuthActivee() ? 'disabled' : ''}>
                  <span>${t}${v === 'code' && !serveur.doubleAuthActivee() ? ' <small>(activez d\'abord la double authentification)</small>' : ''}
                  ${v === 'biometrie' ? '<small class="info-biometrie"></small>' : ''}</span></label>`).join('')}
            </div>
            <div class="actions-ligne">
              <button class="btn btn-primaire btn-petit" id="btn-methode-rapide" type="button">${icone('valider', 16)}Enregistrer mon choix</button>
              ${rapide.methodeActive(u) ? `<button class="btn btn-secondaire btn-petit" id="btn-verrouiller" type="button">${icone('cadenas', 16)}Verrouiller maintenant</button>` : ''}
            </div>`
          : '<p class="aide">Compte technique : connexion uniquement avec le mot de passe et le code de double authentification.</p>'}
        </section>

        <section class="carte">
          <h3>${icone('synchro', 18)} Synchronisation</h3>
          <dl class="infos">
            <dt>Réseau</dt><dd>${estEnLigne() ? 'Connecté' : 'Hors ligne'}</dd>
            <dt>Saisies en attente</dt><dd>${attente}</dd>
          </dl>
          <button class="btn btn-secondaire btn-petit" id="btn-sync" type="button">${icone('synchro', 16)}Synchroniser maintenant</button>
          <label class="interrupteur"><input type="checkbox" id="simul-hors-ligne" ${simulationActive() ? 'checked' : ''}>
            <span>Simuler l'absence de réseau (démonstrations et tests)</span></label>
          <p class="aide">Toutes les saisies sont d'abord gardées sur cet appareil, puis envoyées dès que le réseau revient.</p>
        </section>

        <section class="carte">
          <h3>${icone('palette', 18)} Affichage</h3>
          <div class="segmente" role="radiogroup" aria-label="Thème">
            ${[['auto', 'Automatique'], ['clair', 'Clair'], ['sombre', 'Sombre']].map(([v, t]) => `
              <label><input type="radio" name="theme" value="${v}" ${theme === v ? 'checked' : ''}><span>${t}</span></label>`).join('')}
          </div>
          <p class="aide">Automatique : suit le réglage du téléphone. Le thème sombre économise la batterie.</p>
        </section>

        <section class="carte">
          <h3>${icone('info', 18)} À propos</h3>
          <p>Build Tracking Pro (anciennement AGENTA BTP) · version ${esc(VERSION_APP)}</p>
          <p class="aide">Les données sont gardées sur le serveur (Supabase) et, chiffrées, sur cet appareil pour le travail hors ligne. Pour installer l'application : menu du navigateur → « Ajouter à l'écran d'accueil ».</p>
        </section>
      </div>
    </div>
  `;

  // Connexion rapide choisie (PIN, empreinte, code) : « Se déconnecter » VERROUILLE l'application ; à la
  // reconnexion, la méthode choisie suffit (dans la limite des 7 jours depuis le dernier mot de passe).
  // « Déconnexion complète » : mot de passe redemandé et données retirées du téléphone (comme avant).
  conteneur.querySelector('#btn-deconnexion').addEventListener('click', async () => {
    if (rapide.methodeActive(u) && auth.verrouiller()) {
      toast(`Déconnecté. Pour revenir : ${rapide.METHODES[rapide.methodeActive(u)].toLowerCase()}.`, 'info');
      location.hash = '#/';
      return rafraichir();
    }
    await deconnexionComplete();
  });
  conteneur.querySelector('#btn-deconnexion-complete')?.addEventListener('click', () => deconnexionComplete());

  async function deconnexionComplete() {
    // Audit A6 : à la déconnexion, les données de l'entreprise sont effacées de ce téléphone
    // (elles sont sur le serveur et reviendront à la prochaine connexion en ligne).
    // On ne le fait QUE si tout a été envoyé au serveur : aucune saisie ne doit être perdue.
    const code = codeCourant();
    const synchronise = serveur.dernierContact(code) > 0;
    const attente = synchronise ? await nombreEnAttente() : 0;
    if (synchronise && attente && !await confirmer(`${attente} saisie(s) ne sont pas encore envoyées au serveur. Elles resteront sur ce téléphone (chiffrées) jusqu'à la prochaine connexion. Se déconnecter quand même ?`, { ok: 'Se déconnecter' })) return;
    await auth.deconnecter();
    if (synchronise && !attente) {
      await effacerDonneesLocales(code);
      oublierSynchro(code);
      toast('Déconnecté. Les données ont été retirées de ce téléphone (elles restent sur le serveur).', 'info');
    }
    location.hash = '#/';
    location.reload();
  }

  conteneur.querySelector('#btn-changer-entreprise').addEventListener('click', async () => {
    if (!await confirmer('Se déconnecter et saisir le code d\'une autre entreprise ? Les données de chaque entreprise restent séparées et conservées sur cet appareil.', { ok: 'Changer d\'entreprise' })) return;
    await changerEntreprise();
  });

  /* ---------- Connexion rapide : PIN, empreinte / visage, code de l'application (v0.12) ---------- */
  if (rapide.permise(u)) {
    rapide.biometrieDisponible().then((ok) => {
      if (ok) return;
      const radio = conteneur.querySelector('input[name=methode-rapide][value=biometrie]');
      if (radio) { radio.disabled = true; conteneur.querySelector('.info-biometrie').textContent = ' (non disponible sur ce téléphone ou ce navigateur)'; }
    });
    const champMdp = '<label class="champ"><span>Votre mot de passe actuel</span><input type="password" name="mdp" autocomplete="current-password" required></label>';
    const mdpOk = async (v) => (await auth.verifierMotDePasse(v.mdp) ? '' : 'Mot de passe incorrect.');
    conteneur.querySelector('#btn-methode-rapide').addEventListener('click', async () => {
      const choix = conteneur.querySelector('input[name=methode-rapide]:checked')?.value || 'mdp';
      if (choix === (rapide.methodeActive(u) || 'mdp') && choix !== 'pin') { toast('Aucun changement'); return; }
      if (choix === 'mdp') {
        rapide.effacer(u.id);
        toast('Connexion rapide désactivée : le mot de passe sera demandé.', 'info');
        return rafraichir();
      }
      if (choix === 'pin') {
        const ok = await formulaire({
          titre: 'Choisir un code PIN', ok: 'Activer le PIN',
          html: `${champMdp}
            <label class="champ"><span>Nouveau code PIN (4 à 6 chiffres)</span><input type="password" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" required></label>
            <label class="champ"><span>Confirmer le code PIN</span><input type="password" name="pin2" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" required></label>
            <p class="aide">Évitez 0000, 1234, votre année de naissance… Après 5 erreurs, le PIN est désactivé.</p>`,
          valider: async (v) => {
            const probleme = await mdpOk(v); if (probleme) return probleme;
            if (v.pin !== v.pin2) return 'Les deux codes PIN ne sont pas identiques.';
            try { await rapide.activerPin(u.id, v.pin); return ''; } catch (err) { return err.message; }
          },
        });
        if (ok) { toast('Code PIN activé sur cet appareil'); rafraichir(); }
        return;
      }
      // Empreinte / visage et code de l'application : confirmation du mot de passe d'abord
      const ok = await formulaire({ titre: choix === 'biometrie' ? 'Activer l\'empreinte ou le visage' : 'Activer le code de l\'application', ok: 'Continuer', html: champMdp, valider: mdpOk });
      if (!ok) return;
      if (choix === 'code') {
        rapide.activerCode(u.id);
        toast('Code de l\'application d\'authentification activé pour rouvrir l\'application');
        return rafraichir();
      }
      // Le téléphone demande l'empreinte juste après ce clic (geste de la personne obligatoire)
      if (!await confirmer('Votre téléphone va vous demander votre empreinte ou votre visage pour l\'associer à l\'application.', { ok: 'Configurer' })) return;
      try { await rapide.activerBiometrie(u); toast('Empreinte / visage activé sur cet appareil'); rafraichir(); } catch (err) { toast(err.message, 'erreur'); }
    });
    conteneur.querySelector('#btn-verrouiller')?.addEventListener('click', () => {
      if (auth.verrouiller()) { location.hash = '#/'; rafraichir(); }
    });
  }

  /* ---------- Double authentification au choix (comptes non techniques) ---------- */
  conteneur.querySelector('#btn-mfa-on')?.addEventListener('click', () => allerA('#/parametres/double-auth'));
  conteneur.querySelector('#btn-mfa-off')?.addEventListener('click', async () => {
    if (!await confirmer('Désactiver la double authentification ? Votre mot de passe suffira de nouveau pour vous connecter.', { ok: 'Désactiver', danger: true })) return;
    try { await serveur.desactiverDoubleAuth(); toast('Double authentification désactivée', 'info'); rafraichir(); } catch (err) { toast(err.message, 'erreur'); }
  });

  conteneur.querySelector('#btn-mdp').addEventListener('click', async () => {
    const ok = await formulaire({
      titre: 'Changer mon mot de passe',
      ok: 'Enregistrer',
      html: `
        <label class="champ"><span>Mot de passe actuel</span><input type="password" name="ancien" autocomplete="current-password" required></label>
        <label class="champ"><span>Nouveau mot de passe</span><input type="password" name="nouveau" autocomplete="new-password" required></label>
        <label class="champ"><span>Confirmer le nouveau mot de passe</span><input type="password" name="confirmation" autocomplete="new-password" required></label>
        <p class="aide">Au moins 10 caractères, avec majuscules, minuscules, chiffres et un symbole.</p>`,
      // La vérification et l'enregistrement se font dans la fenêtre, pour afficher l'erreur sur place
      valider: async (v) => {
        if (v.nouveau !== v.confirmation) return 'Les deux nouveaux mots de passe ne sont pas identiques.';
        try { await auth.changerMotDePasse(v.ancien, v.nouveau); return ''; } catch (err) { return err.message; }
      },
    });
    if (ok) { toast('Mot de passe modifié'); rafraichir(); }
  });

  conteneur.querySelector('#btn-sync').addEventListener('click', async () => {
    if (!estEnLigne()) { toast('Pas de réseau : envoi impossible pour le moment', 'info'); return; }
    await synchroniser();
    toast('Synchronisation terminée');
    rafraichir();
  });

  conteneur.querySelector('#simul-hors-ligne').addEventListener('change', (e) => {
    simulerHorsLigne(e.target.checked);
    toast(e.target.checked ? 'Mode hors ligne simulé' : 'Réseau rétabli', 'info');
    setTimeout(rafraichir, 300);
  });

  conteneur.querySelectorAll('[name="theme"]').forEach((r) => r.addEventListener('change', () => {
    localStorage.setItem('btp_theme', r.value);
    appliquerTheme(r.value);
  }));
}
