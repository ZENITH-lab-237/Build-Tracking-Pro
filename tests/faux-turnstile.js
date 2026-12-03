// Faux Cloudflare Turnstile pour les tests automatiques (jamais chargé par l'application réelle).
// Un navigateur automatique est reconnu comme robot par le vrai Turnstile : les tests remplacent
// donc le script de Cloudflare par celui-ci, qui valide tout de suite avec un jeton factice.
// (Le serveur de production, s'il exige le jeton, refusera ce jeton factice : c'est voulu.)
window.turnstile = {
  render(el, o) {
    el.textContent = '[Turnstile de test]';
    setTimeout(() => o.callback('JETON-DE-TEST'), 30);
    return 'faux-' + Math.random();
  },
  remove() {},
};
