// Audit de sécurité « 20 points » (v0.20), serveur de DÉMONSTRATION (et contrôles sans risque sur la production).
//  - inscription libre refusée par la base (déclencheur private.refuser_inscription_libre) ;
//  - création de compte par la direction (fonction gerer-comptes) toujours possible ;
//  - CORS : une autre adresse que l'application est refusée par les fonctions serveur ;
//  - production : réglages d'authentification (anti-robot exigé à la connexion et à l'inscription).
// Lancer avec : NODE_USE_ENV_PROXY=1 node tests/serveur-audit-securite.test.js
// Le compte créé s'appelle « tst.audit.<date> » : il est désactivé à la fin ; l'effacer ensuite (tests/README.md).
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const DEMO = { url: 'https://jpuzsctvpphqaghncjvc.supabase.co', cle: 'sb_publishable_9OM1mCo52vseUnXPQvVQbQ_M1cvYTEK' };
const PROD = { url: 'https://trecjiqogwlsbirccqan.supabase.co', cle: 'sb_publishable_jxiOIeES6Ax6ruuebIgYZw_7eixK-Oi' };
const APP = 'https://zenith-lab-237.github.io';
const S = Date.now().toString(36);
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

async function connexion(identifiant, motDePasse) {
  const r = await fetch(`${DEMO.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: DEMO.cle, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${identifiant}@demo.btp.example.com`, password: motDePasse }) });
  return r.json();
}
const comptes = (t, corps, origine = APP) => fetch(`${DEMO.url}/functions/v1/gerer-comptes`, {
  method: 'POST', headers: { apikey: DEMO.cle, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', Origin: origine }, body: JSON.stringify(corps),
});

(async () => {
  /* ---------- 1. Inscription libre : refusée ---------- */
  for (const [nom, p] of [['démonstration', DEMO], ['production', PROD]]) {
    const r = await fetch(`${p.url}/auth/v1/signup`, { method: 'POST', headers: { apikey: p.cle, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `audit.intrus.${S}@gmail.com`, password: 'Intrus-2026!xyz', data: { cree_par: 'btp' } }) });
    const j = await r.json().catch(() => ({}));
    console.log(`      ${nom} : inscription → ${r.status} ${j.error_code || ''} ${j.msg || ''}`.slice(0, 160));
    verif(!r.ok && !j.access_token && !j.id && !j.user, `${nom} : inscription libre refusée`);
  }

  /* ---------- 2. Création par la direction : acceptée, et le compte peut se connecter ---------- */
  const dg = await connexion('dg', mdp('dg'));
  verif(Boolean(dg.access_token), 'DG de démonstration connecté');
  const identifiant = `tst.audit.${S}`;
  const motDePasse = `Tst-${S}-Audit!9`;
  const compte = { identifiant, local_id: `u_tst_${S}`, nom: 'Compte de test audit', fonction: 'Test', role: 'equipe', chantiers: [] };
  let r = await comptes(dg.access_token, { action: 'creer_compte', compte, motDePasse });
  let j = await r.json();
  verif(r.ok && j.ok, `création d'un compte par le DG (gerer-comptes) ${j.erreur || ''}`);
  const nouveau = await connexion(identifiant, motDePasse);
  verif(Boolean(nouveau.access_token), 'le compte créé par la direction peut se connecter');

  /* ---------- 3. CORS : autre adresse refusée ---------- */
  r = await comptes(dg.access_token, { action: 'maj_compte', compte: { ...compte, actif: false } }, 'https://pirate.example.org');
  verif(r.status === 403, `gerer-comptes : appel depuis une autre adresse refusé (${r.status})`);
  for (const [nom, p] of [['démonstration', DEMO], ['production', PROD]]) {
    for (const fn of ['code-entreprise', 'serveurs-appel', 'assistant-ia']) {
      const pre = await fetch(`${p.url}/functions/v1/${fn}`, { method: 'OPTIONS', headers: { Origin: 'https://pirate.example.org', 'Access-Control-Request-Method': 'POST' } });
      const acao = pre.headers.get('access-control-allow-origin') || '';
      verif(acao !== '*' && acao !== 'https://pirate.example.org', `${nom} : ${fn} n'autorise pas une autre adresse (${acao || 'aucune'})`);
    }
  }
  // La production n'accepte plus les adresses de test locales
  const pre = await fetch(`${PROD.url}/functions/v1/code-entreprise`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:8080', 'Access-Control-Request-Method': 'POST' } });
  verif(pre.headers.get('access-control-allow-origin') === APP, 'production : localhost n\'est plus une adresse autorisée');

  /* ---------- 4. Production : anti-robot exigé ---------- */
  r = await fetch(`${PROD.url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: PROD.cle, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'personne@inexistant.invalid', password: 'x' }) });
  j = await r.json();
  verif(j.error_code === 'captcha_failed', 'production : connexion sans jeton anti-robot refusée');
  r = await fetch(`${PROD.url}/auth/v1/settings`, { headers: { apikey: PROD.cle } });
  j = await r.json();
  verif(j.external?.anonymous_users === false && Object.entries(j.external || {}).filter(([k, v]) => v && k !== 'email').length === 0,
    'production : ni connexion anonyme ni fournisseur externe');

  /* ---------- Rangement : le compte de test est désactivé (plus de connexion) ---------- */
  r = await comptes(dg.access_token, { action: 'maj_compte', compte: { ...compte, actif: false } });
  verif(r.ok, 'compte de test désactivé');
  const apres = await connexion(identifiant, motDePasse);
  verif(!apres.access_token, 'compte désactivé : connexion refusée');

  console.log(`\nCOMPTE DE TEST : ${identifiant}`);
  console.log(`RÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error('ERREUR', e); process.exit(1); });
