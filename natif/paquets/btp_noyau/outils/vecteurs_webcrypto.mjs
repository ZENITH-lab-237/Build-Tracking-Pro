// Vecteurs de compatibilité produits par la Web Crypto de Node (la MÊME API que le navigateur),
// en suivant exactement js/e2e.js et js/auth.js. Le cœur C doit les relire à l'identique.
//   node outils/vecteurs_webcrypto.mjs > test/vecteurs_webcrypto.json     (produire)
//   node outils/vecteurs_webcrypto.mjs verifier <fichier.json>            (relire ce que le C a produit)
// Données FICTIVES uniquement (clés de test jetables).
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

const b64 = (o) => Buffer.from(new Uint8Array(o)).toString('base64');
const deB64 = (t) => new Uint8Array(Buffer.from(t, 'base64'));
const enc = new TextEncoder();
const INFO = enc.encode('btp-e2e-v1');

async function cleEmballage(secret, sel) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: sel, info: INFO }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const importerPublique = (jwk) => crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);

async function produire() {
  // 1. Empreinte de mot de passe (js/auth.js : PBKDF2-SHA256, 600 000 itérations, 32 octets, base64)
  const sel = b64(crypto.getRandomValues(new Uint8Array(16)));
  const mdp = 'Chantier@Douala2026';
  const k = await crypto.subtle.importKey('raw', enc.encode(mdp), 'PBKDF2', false, ['deriveBits']);
  const hash = b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deB64(sel), iterations: 600000 }, k, 256));

  // 2. Message chiffré de bout en bout (js/e2e.js) pour un appareil destinataire
  const dest = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const destJwk = await crypto.subtle.exportKey('jwk', dest.privateKey);
  const uuid = '00000000-0000-4000-8000-000000000001', appareil = 'appareil-test-1';
  const cleMessage = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const brute = new Uint8Array(await crypto.subtle.exportKey('raw', cleMessage));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const contenu = { t: 'Livraison du ciment prévue demain à 7 h — chantier de Bonabéri. 🚚' };
  const texte = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cleMessage, enc.encode(JSON.stringify(contenu)));
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephJwk = await crypto.subtle.exportKey('jwk', eph.publicKey);
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importerPublique(destJwk) }, eph.privateKey, 256);
  const kw = await cleEmballage(secret, enc.encode(`${uuid}/${appareil}`));
  const ivk = crypto.getRandomValues(new Uint8Array(12));
  const emballee = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivk }, kw, brute);
  const fichierIv = crypto.getRandomValues(new Uint8Array(12));
  const fichier = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: fichierIv }, cleMessage, enc.encode('%PDF-1.7 devis fictif'));

  // 3. Code de sécurité (js/e2e.js codeSecurite) pour deux clés publiques
  const a = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])).publicKey);
  const b = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])).publicKey);
  const cles = [{ user_id: 'uuid-a', cle_publique: { x: a.x, y: a.y } }, { user_id: 'uuid-b', cle_publique: { x: b.x, y: b.y } }];
  const morceaux = cles.map((c) => `${c.user_id}:${c.cle_publique.x}:${c.cle_publique.y}`).sort();
  const emp = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(morceaux.join('|'))));
  const groupes = [];
  for (let i = 0; i < 12; i++) groupes.push(String(((emp[i * 2] << 16) | (emp[i * 2 + 1] << 8) | emp[(i + 12) % 32]) % 100000).padStart(5, '0'));

  console.log(JSON.stringify({
    note: 'Vecteurs FICTIFS produits par Web Crypto (Node) selon js/e2e.js et js/auth.js',
    mdp: { motDePasse: mdp, sel, iterations: 600000, hash },
    e2e: {
      destinataire: { uuid, appareil, d: destJwk.d, x: destJwk.x, y: destJwk.y },
      texte: b64(texte),
      chiffre: { v: 1, alg: 'P256-HKDF-AESGCM', eph: { kty: 'EC', crv: 'P-256', x: ephJwk.x, y: ephJwk.y }, iv: b64(iv), cles: { [`${uuid}/${appareil}`]: `${b64(ivk)}.${b64(emballee)}` } },
      contenu,
      fichier: { iv: b64(fichierIv), donnees: b64(fichier), clair: '%PDF-1.7 devis fictif' },
    },
    codeSecurite: { cles, code: groupes.join(' ') },
  }, null, 2));
}

// Relit un message produit par le cœur C (sens natif -> web)
async function verifier(chemin) {
  const v = JSON.parse(readFileSync(chemin, 'utf8'));
  const prive = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: v.destinataire.x, y: v.destinataire.y, d: v.destinataire.d, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const entree = v.chiffre.cles[`${v.destinataire.uuid}/${v.destinataire.appareil}`];
  const [ivk, emballee] = entree.split('.');
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importerPublique(v.chiffre.eph) }, prive, 256);
  const kw = await cleEmballage(secret, enc.encode(`${v.destinataire.uuid}/${v.destinataire.appareil}`));
  const brute = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(ivk) }, kw, deB64(emballee));
  const cle = await crypto.subtle.importKey('raw', brute, 'AES-GCM', false, ['decrypt']);
  const clair = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(v.chiffre.iv) }, cle, deB64(v.texte))));
  if (clair.t !== v.attendu) throw new Error(`texte différent : ${clair.t}`);
  console.log('web relit le message natif : OK');
}

if (process.argv[2] === 'verifier') await verifier(process.argv[3]);
else await produire();
