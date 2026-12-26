// Exporte les données FICTIVES de démonstration de la version web (js/seed.js) en JSON,
// pour les captures d'écran et les tests de l'application native. Elles ne sont jamais
// intégrées à l'application : main_capture.dart les lit depuis un fichier passé en paramètre.
//   node outils/exporter_demo.mjs sortie.json
import { register } from 'node:module';
import { writeFileSync } from 'node:fs';

// db.js et store.js utilisent IndexedDB (navigateur) : on les remplace par un enregistreur en mémoire
const faux = `
  export const COLLECTIONS = ['parametres','utilisateurs','chantiers','marges','lignesBudget','articles','depenses','mouvementsStock',
    'demandesAchat','rapports','signalements','etapes','produits','tarifs','clients','ventes','livraisons','mouvementsProduits','encaissements'];
  globalThis.__demo = {};
  export async function vider() {}
  export async function ecrire(c, d) { (globalThis.__demo[c] ??= []).push(d); }
  export async function toutLire() { return []; }
  export async function lister() { return []; }
  export async function enregistrer() {}
`;
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, suivant) {
    if (/\\/(db|store)\\.js$/.test(s)) return { url: 'data:text/javascript,' + ${JSON.stringify(encodeURIComponent(faux))}, shortCircuit: true };
    return suivant(s, c);
  }`));
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const seed = await import(new URL('../../js/seed.js', import.meta.url));
await seed.chargerDonneesDemo();
const demo = globalThis.__demo;
// Pas d'empreintes de mot de passe dans l'export (inutiles pour les captures)
for (const u of demo.utilisateurs ?? []) delete u.mdp;
writeFileSync(process.argv[2] ?? 'demo.json', JSON.stringify(demo));
console.log(Object.entries(demo).map(([k, v]) => `${k}:${v.length}`).join(' '));
