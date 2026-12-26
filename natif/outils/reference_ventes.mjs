// Référence des calculs de vente de la version web (js/ventes.js) pour test/ventes_test.dart
import { register } from 'node:module';
const stub = 'export const x=1; export function signature(){return {}}; export function sessionOuverte(){return false}; export function estConnecte(){return false}; export function sb(){}; export async function lister(){return []}; export async function obtenir(){return null}; export async function enregistrer(){};';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){ if(/\\/(store|serveur|auth)\\.js$/.test(s)) return {url:'data:text/javascript,'+${JSON.stringify(encodeURIComponent(stub))},shortCircuit:true}; return n(s,c); }`));
const V = await import(new URL('../../js/ventes.js', import.meta.url));
const nombres=[0,1,16,17,21,71,80,81,99,100,180,200,1000,1080,80000,200000,1250000,2000000,21000071,999999999,1000000000,3480250];
const lettres = Object.fromEntries(nombres.map(n=>[n,V.enLettres(n)]));
const cas=[[[{quantite:3,prixHT:12500},{quantite:7.5,prixHT:3333}],5,19.25],[[{quantite:120,prixHT:18500}],0,19.25],[[{quantite:1,prixHT:999}],12.5,19.25]];
const tot = cas.map(([l,r,t])=>V.totaux(l,r,t));
console.log(JSON.stringify({lettres, cas, tot}));
