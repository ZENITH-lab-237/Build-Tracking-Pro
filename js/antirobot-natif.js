/**
 * antirobot-natif.js — Jeton anti-robot pour les applications natives Windows et Android (v0.21).
 *
 * L'application native ouvre antirobot-natif.html dans sa fenêtre intégrée (WebView). Cloudflare Turnstile
 * vérifie la personne ; le jeton (à usage unique, valable 5 minutes) est remis à l'application par le pont
 * JavaScript de la fenêtre intégrée. L'application le joint à sa demande de connexion : c'est le SERVEUR
 * (Supabase Auth) qui le fait vérifier par Cloudflare.
 *
 * Ponts acceptés : flutter_inappwebview (callHandler) ou un canal nommé « BTPNatif » (postMessage).
 * Dans un navigateur ordinaire, la page n'a rien à faire et le dit.
 */
(function () {
  'use strict';
  var CLE_SITE = '0x4AAAAAAGbDhaW3t8TCOJHs'; // clé PUBLIQUE du widget « Build Tracking Pro »
  var etat = document.getElementById('etat');
  var action = (new URLSearchParams(location.search).get('action') || 'connexion').replace(/[^a-z_-]/gi, '').slice(0, 32);

  function dire(texte, classe) { etat.textContent = texte; etat.className = classe || ''; }

  function remettre(message) {
    var json = JSON.stringify(message);
    if (window.flutter_inappwebview && window.flutter_inappwebview.callHandler) {
      window.flutter_inappwebview.callHandler('antirobot', json); return true;
    }
    if (window.BTPNatif && window.BTPNatif.postMessage) { window.BTPNatif.postMessage(json); return true; }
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
