/**
 * scripts/generer-code-secours.mjs — Tire au sort le CODE DE SECOURS de la démonstration (8 chiffres).
 *
 * Il sert à « Mot de passe oublié ? » sur l'écran de connexion de l'entreprise DEMO (provisoire,
 * voir supabase/functions-demo/mot-de-passe-oublie/).
 *
 *   1. le code en clair est écrit SEULEMENT dans prive/identifiants-demo.json (jamais publié) ;
 *   2. la commande SQL affichée enregistre son EMPREINTE sur le serveur de démonstration ;
 *   3. relancer scripts/generer-pdf-identifiants.py pour mettre le code dans le PDF.
 */
import { randomBytes, randomInt, pbkdf2Sync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FICHIER = 'prive/identifiants-demo.json';
const ITERATIONS = 200_000;

// Pas de code trop simple à deviner (répétitions, suites)
let code;
do code = String(randomInt(0, 100_000_000)).padStart(8, '0');
while (new Set(code).size < 5 || '01234567890'.includes(code) || '09876543210'.includes(code));

const sel = randomBytes(16);
const empreinte = pbkdf2Sync(code, sel, ITERATIONS, 32, 'sha256');
const prive = JSON.parse(readFileSync(FICHIER, 'utf8'));
writeFileSync(FICHIER, JSON.stringify({ ...prive, codeSecours: `${code.slice(0, 4)} ${code.slice(4)}` }, null, 2));

console.log(`-- À exécuter sur le serveur de DÉMONSTRATION (jpuzsctvpphqaghncjvc) :
insert into private.code_secours (sel, empreinte, iterations) values ('${sel.toString('base64')}', '${empreinte.toString('base64')}', ${ITERATIONS})
on conflict (seul) do update set sel = excluded.sel, empreinte = excluded.empreinte, iterations = excluded.iterations, cree_le = now();`);
