# Charte de sécurité des concepteurs de Build Tracking Pro

À lire et signer par chaque concepteur. Une page, dix règles.

1. **Mon mot de passe est à moi seul.** Je ne le donne à personne, je ne l'écris pas en clair dans un
   message, un fichier ou un outil d'IA. J'utilise le gestionnaire de mots de passe de l'équipe.
2. **Double authentification partout** : Build Tracking Pro, GitHub, Supabase, Cloudflare, ma messagerie e-mail.
3. **Mon téléphone est verrouillé** (code ou empreinte) et à jour. Je préviens immédiatement si je le perds.
4. **Jamais de vraies données d'un client** (SCCP...) dans un outil d'IA, un message non chiffré, une clé USB
   ou un ordinateur partagé. Les essais se font sur l'entreprise DEMO (serveur de démonstration).
5. **Aucun accès à une entreprise sans l'accord de son DG** : je demande un accès support, avec un motif
   honnête, pour la durée nécessaire, et je le termine (« J'ai terminé ») dès que j'ai fini.
6. **Aucune clé secrète dans le code** ni dans le dépôt GitHub (le contrôle automatique le vérifie).
7. **Aucune modification directe de la production** sans l'avoir essayée sur le serveur de démonstration
   et sans avoir relancé les tests (`tests/`).
8. **Je lis le journal de sécurité** chaque semaine ; une connexion que je ne reconnais pas = je change mon
   mot de passe et je préviens les autres concepteurs.
9. **Incident = j'agis tout de suite** en suivant le plan (`docs/PLAN_INCIDENT.md`), même si je ne suis pas sûr.
10. **Départ de l'équipe** : mon compte concepteur est désactivé le jour même ; je rends les accès.

Nom : ____________________   Date : ____________   Signature : ____________________
