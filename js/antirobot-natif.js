/**
 * antirobot-natif.js — Jeton anti-robot pour les applications natives Windows et Android (v0.21).
 *
 * L'application native ouvre antirobot-natif.html dans sa fenêtre intégrée (WebView). Cloudflare Turnstile
 * vérifie la personne ; le jeton (à usage unique, valable 5 minutes) est remis à l'application par le pont
 * JavaScript de la fenêtre intégrée. L'application le joint à sa demande de connexion : c'est le SERVEUR
 * (Supabase Auth) qui le fait vérifier par Cloudflare.
 *
 * Ponts acceptés :
 *   - Android : canal « BTPNatif » de la fenêtre intégrée officielle (webview_flutter, postMessage) ;
 *   - Windows (v0.21.1) : la page s'ouvre dans le NAVIGATEUR de l'ordinateur ; l'application attend le jeton
 *     sur un petit serveur local (127.0.0.1, port au hasard). La page n'y renvoie le jeton QUE si l'adresse
 *     de retour est exactement http://127.0.0.1:<port>/jeton et accompagnée d'un code « etat » à usage unique
 *     (32 caractères hexadécimaux tirés par le cœur C) : aucun autre site ne peut récupérer un jeton.
 * Dans un navigateur ordinaire, la page n'a rien à faire et le dit.
 */
(function () {
  'use strict';
  var CLE_SITE = '0x4AAAAAAGbDhaW3t8TCOJHs'; // clé PUBLIQUE du widget « Build Tracking Pro »
  var etat = document.getElementById('etat');
  var parametres = new URLSearchParams(location.search);
  var action = (parametres.get('action') || 'connexion').replace(/[^a-z_-]/gi, '').slice(0, 32);
  // Retour vers l'application Windows : UNIQUEMENT la boucle locale de l'ordinateur, avec le code à usage unique
  var retour = parametres.get('retour') || '';
  var etatRetour = parametres.get('etat') || '';
  var port = (/^http:\/\/127\.0\.0\.1:([0-9]{4,5})\/jeton$/.exec(retour) || [])[1];
  var retourValide = Boolean(port) && Number(port) >= 1024 && Number(port) <= 65535 && /^[a-f0-9]{32}$/.test(etatRetour);

  function dire(texte, classe) { etat.textContent = texte; etat.className = classe || ''; }

  function remettre(message) {
    var json = JSON.stringify(message);
    if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
      window.flutter_inappwebview.callHandler('antirobot', json); return true;
    }
    if (window.BTPNatif && window.BTPNatif.postMessage) { window.BTPNatif.postMessage(json); return true; }
    if (retourValide && message.type === 'jeton') {
      dire('Vérification réussie : retour à l\'application…', 'ok');
      location.replace(retour + '?etat=' + etatRetour + '&jeton=' + encodeURIComponent(message.jeton));
      return true;
    }
    return false;
  }

  var rendu = false;
  function surTurnstilePret() {
    if (rendu || !window.turnstile) return;
    rendu = true;
    dire('');
    window.turnstile.render('#cadre', {
      sitekey: CLE_SITE,
      action: action,
      appearance: 'always',
      theme: 'dark',
      language: 'fr',
      callback: function (jeton) {
        dire('Vérification réussie.', 'ok');
        if (!remettre({ type: 'jeton', jeton: jeton })) dire('Page réservée aux applications Build Tracking Pro pour Windows et Android.', 'ko');
      },
      'error-callback': function () { dire('Vérification impossible. Réessayez.', 'ko'); remettre({ type: 'erreur' }); },
      'expired-callback': function () { dire('Vérification expirée : elle recommence.'); window.turnstile.reset(); },
    });
  }

  var s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.onload = surTurnstilePret;
  s.async = true;
  s.onerror = function () { dire('Cloudflare injoignable : vérifiez la connexion.', 'ko'); remettre({ type: 'injoignable' }); };
  document.head.appendChild(s);
})();
