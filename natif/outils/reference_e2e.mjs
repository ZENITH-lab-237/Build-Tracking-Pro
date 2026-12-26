// Compatibilité du chiffrement de bout en bout : fait tourner le VRAI js/e2e.js (application web) dans Node,
// avec un faux serveur, une fausse base IndexedDB et un faux localStorage. Utilisé par test/e2e_test.dart.
//
//   node outils/reference_e2e.mjs generer <x_natif> <y_natif> <sortie.json>
//        le web chiffre un message + un fichier pour lui-même ET pour l'appareil natif ; code de sécurité
//   node outils/reference_e2e.mjs verifier <entree.json>
//        le web déchiffre un message + un fichier chiffrés par l'application native
//
// (Pour l'essai seulement, la clé privée web est rendue exportable afin de passer d'une étape à l'autre.)
import { register } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const stub = 'export function sb(){ return globalThis.__sb } export function codeCourant(){ return "TEST" }';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){ if(/\\/(serveur|plateforme)\\.js$/.test(s)) return {url:'data:text/javascript,'+${JSON.stringify(encodeURIComponent(stub))},shortCircuit:true}; return n(s,c); }`));

// --- Faux navigateur ---
const magasin = new Map();
globalThis.indexedDB = {
  open() {
    const r = {};
    queueMicrotask(() => {
      r.result = {
        createObjectStore() {},
        transaction() {
          const t = {
            objectStore() {
              return {
                get(k) { const q = {}; queueMicrotask(() => { q.result = magasin.get(k); q.onsuccess?.(); }); return q; },
                put(v, k) { magasin.set(k, v); queueMicrotask(() => t.oncomplete?.()); },
              };
            },
          };
          return t;
        },
      };
      r.onupgradeneeded?.();
      r.onsuccess?.();
    });
    return r;
  },
};
const ls = new Map();
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
const generer = crypto.subtle.generateKey.bind(crypto.subtle);
crypto.subtle.generateKey = (alg, _extractible, usages) => generer(alg, true, usages);

// --- Faux serveur (table cles_appareils) ---
const cles = [];
globalThis.__sb = {
  from() {
    return {
      upsert: async (ligne) => { const i = cles.findIndex((c) => c.user_id === ligne.user_id && c.appareil_id === ligne.appareil_id); if (i >= 0) cles[i] = ligne; else cles.push(ligne); return { error: null }; },
      select() { return { in: async (_col, ids) => ({ data: cles.filter((c) => ids.includes(c.user_id)), error: null }) }; },
    };
  },
};

const e2e = await import(new URL('../../js/e2e.js', import.meta.url));
const b64 = (o) => Buffer.from(o).toString('base64');
const UUID_WEB = '11111111-1111-4111-8111-111111111111';
const UUID_NATIF = '22222222-2222-4222-8222-222222222222';
const [mode, ...args] = process.argv.slice(2);

if (mode === 'generer') {
  const [x, y, sortie] = args;
  if (!await e2e.publierCle(UUID_WEB)) throw new Error('publication impossible');
  cles.push({ user_id: UUID_NATIF, appareil_id: 'appareil-natif-1', cle_publique: { kty: 'EC', crv: 'P-256', x, y } });
  const cle = await e2e.nouvelleCle();
  const fichier = await e2e.chiffrerFichier(new Blob([new TextEncoder().encode('%PDF-1.4 plan de ferraillage R+2')]), cle);
  const c = await e2e.chiffrer({ t: 'Bonjour 🚧 coulage demain 7 h', p: [{ nom: 'plan.pdf', type: 'application/pdf', iv: fichier.iv }] }, [UUID_WEB, UUID_NATIF], cle);
  const { code } = await e2e.codeSecurite(UUID_WEB, UUID_NATIF);
  const moi = magasin.get(`TEST:${UUID_WEB}`);
  writeFileSync(sortie, JSON.stringify({
    uuidWeb: UUID_WEB, uuidNatif: UUID_NATIF, appareilWeb: moi.appareilId, publiqueWeb: moi.publique,
    priveWeb: await crypto.subtle.exportKey('jwk', moi.prive),
    texte: c.texte, chiffre: c.chiffre, fichier: b64(new Uint8Array(await fichier.blob.arrayBuffer())), code,
  }));
} else if (mode === 'verifier') {
  const d = JSON.parse(readFileSync(args[0], 'utf8'));
  const prive = await crypto.subtle.importKey('jwk', d.priveWeb, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  magasin.set(`TEST:${d.uuidWeb}`, { appareilId: d.appareilWeb, prive, publique: d.publiqueWeb });
  ls.set('btp_appareil_id', d.appareilWeb);
  const r = await e2e.dechiffrer(d.texte, d.chiffre, d.uuidWeb);
  if (r.erreur) { console.log(JSON.stringify({ erreur: r.erreur })); process.exit(1); }
  const p = r.contenu.p[0];
  const blob = await e2e.dechiffrerFichier(Buffer.from(d.fichier, 'base64'), r.cle, p.iv, p.type);
  console.log(JSON.stringify({ contenu: r.contenu, fichier: Buffer.from(await blob.arrayBuffer()).toString('utf8') }));
} else {
  console.error('usage : generer <x> <y> <sortie> | verifier <entree>');
  process.exit(2);
}
