// Référence des règles de communication de la version web (js/messagerie-regles.js) pour test/messagerie_test.dart :
// pour chaque paire de comptes de démonstration, « a peut-il écrire à b ? » (vrai / faux).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){ if(/\\/auth\\.js$/.test(s)) return {url:'data:text/javascript,export const ROLES={}',shortCircuit:true}; return n(s,c); }`));
const R = await import(new URL('../../js/messagerie-regles.js', import.meta.url));
const comptes = JSON.parse(readFileSync(process.argv[2], 'utf8')).utilisateurs;
const resultat = {};
for (const a of comptes) for (const b of comptes) resultat[`${a.id}>${b.id}`] = R.peutEcrireA(a, b).permis;
console.log(JSON.stringify(resultat));
