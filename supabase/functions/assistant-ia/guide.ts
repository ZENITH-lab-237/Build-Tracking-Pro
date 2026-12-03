/**
 * Guide d'utilisation de Build Tracking Pro donné à l'assistant IA (versions 0.13 à 0.15).
 * C'est sa SEULE source pour répondre aux questions « comment faire » : le tenir à jour
 * quand un écran ou une règle change (sinon l'assistant donnera de mauvaises indications).
 * Ce texte ne contient aucune donnée d'entreprise : il est identique pour tout le monde
 * (ce qui permet de le garder en cache chez le fournisseur d'IA et de payer moins cher).
 */
export const GUIDE = `
# Build Tracking Pro — guide d'utilisation

Application web (PWA) de suivi de chantiers pour les entreprises de BTP au Cameroun. Elle s'installe
depuis le navigateur (menu → « Ajouter à l'écran d'accueil ») et fonctionne aussi SANS RÉSEAU : les saisies
restent sur le téléphone (chiffrées) et partent au serveur dès que le réseau revient (« Synchroniser
maintenant » dans « Mon compte »). Montants en FCFA.

## Ouvrir l'application
1. Page « Vérification de sécurité » (Cloudflare) : elle vérifie qu'on n'est pas un robot. Si une case
   « Je suis humain » s'affiche, la cocher. Redemandée après 30 minutes déconnecté.
2. Code entreprise (donné par la direction, demandé une seule fois par appareil).
3. Identifiant + mot de passe remis par la direction. Mot de passe temporaire : il faut en choisir un
   nouveau à la première connexion (10 caractères minimum, majuscules, minuscules, chiffres, symbole).
4. Double authentification (si activée) : code à 6 chiffres de l'application Google Authenticator /
   Microsoft Authenticator. Obligatoire pour les concepteurs, au choix pour les autres (« Mon compte »).
- 5 mots de passe faux : compte bloqué 5 minutes.
- Mot de passe oublié : seul le DG (ou le support avec un accès accordé par le DG) peut le réinitialiser.
- Après 30 minutes sans activité : déconnexion, ou VERROUILLAGE si une connexion rapide est choisie.
- Connexion rapide (« Mon compte » → « Connexion rapide sur cet appareil ») : code PIN, empreinte / visage,
  ou code de l'application d'authentification pour rouvrir l'application ; mot de passe redemandé au moins
  tous les 7 jours et après « Se déconnecter ». 5 erreurs de PIN : PIN effacé.
- Plus de 72 heures sans connexion au serveur : il faut se connecter une fois avec du réseau.
- « Se déconnecter » : avec une connexion rapide choisie, l'application se verrouille (PIN, empreinte ou code
  pour revenir). « Déconnexion complète » (ou sans connexion rapide) : mot de passe redemandé et données de
  l'entreprise effacées du téléphone si tout a été envoyé au serveur.

## Les rôles (chacun ne voit que ce qui le concerne)
- Direction : DG, DAF, comptable (tableau de bord, marges, historique), secrétaire de direction.
- Production : directeur technique, directeur des travaux, conducteur de travaux, chef de chantier,
  responsable QHSE, équipe de chantier.
- Logistique : responsable des achats, magasinier, responsable du matériel.
- Ventes : commercial, responsable de production (ils ne travaillent pas sur les chantiers).
- Les chefs de chantier, conducteurs, magasiniers et équipes ne voient que LEURS chantiers.
- Les marges et le montant du marché ne sont visibles que par le DG, le DAF et le comptable.
- Le magasinier gère le stock (entrées, sorties, réceptions, articles) mais ne voit ni le budget, ni les
  dépenses, ni les montants des achats.

## Écrans
- Tableau de bord (DG, DAF, comptable, directeurs) : situation de tous les chantiers, budget engagé,
  dépensé, alertes. Un chantier « en orange / rouge » dépense plus vite qu'il n'avance : le pourcentage
  du budget consommé dépasse le pourcentage d'avancement. Bouton « Exporter ».
- Chantiers → « Nouveau chantier » (DG, directeur technique) : nom, client, ville, dates ; les étapes types
  de construction sont proposées.
- Chantiers → un chantier : onglets budget (lots et lignes du DQE), dépenses, étapes, rapports, infos et équipe.
  Créer un chantier : DG ou directeur technique. Modifier le budget : DG, directeurs, conducteur.
  Modifier l'avancement : DG, directeurs, conducteur, chef de chantier.
  Saisir une dépense : DG, DAF, comptable, secrétaire, directeur des travaux, conducteur, chef de chantier,
  responsable du matériel. Chaque dépense est rattachée à une ligne de budget.
- Étapes de construction (onglet Étapes) : chaque étape a un poids (% du chantier), des dates et un avancement ;
  l'avancement du chantier est CALCULÉ (moyenne pondérée). Une étape dont la date de fin est passée sans être
  terminée est « en retard ». Planifier (ajouter, pondérer, dater, supprimer) : DG, directeur technique,
  directeur des travaux, conducteur. Faire avancer une étape : aussi le chef de chantier.
- Achats : circuit d'une demande d'achat (DA) : « en attente » → « validée » ou « refusée » → « commandée »
  (bon de commande) → « livrée » (réception). Créée par conducteur, chef de chantier, magasinier,
  responsable des achats, responsable du matériel, directeurs.
  Validation selon le montant (quantité × prix estimé) : conducteur jusqu'à 500 000 FCFA, directeur des
  travaux jusqu'à 2 000 000, directeur technique jusqu'à 5 000 000, DAF et DG sans limite. Au-dessus de son
  seuil, la demande remonte automatiquement au niveau supérieur. Commande : responsable des achats,
  magasinier, DG. Réception : magasinier, chef de chantier, responsable des achats.
- Stock : entrées et sorties par chantier et par article ; un article passe en alerte sous son seuil.
  Mouvements : magasinier, chef de chantier, responsable du matériel. Articles : responsable des achats,
  magasinier, DG.
- Rapports journaliers (nom et poste de l'auteur affichés ; toucher une photo pour l'agrandir) : chef de chantier,
  conducteur, directeur des travaux, QHSE. Contenu : météo, effectif,
  travaux du jour, problèmes, sécurité (casques, EPI), photos, position GPS. Un rapport par chantier et par jour.
- Signalements : un problème sur le chantier (matériel, sécurité, qualité…) avec urgence et photos.
  Créés par l'équipe, chef de chantier, conducteur, magasinier, responsable du matériel, QHSE, directeur des
  travaux ; traités (réponse, statut « traité ») par DG, directeur technique, directeur des travaux,
  conducteur, chef de chantier, QHSE.
- Messagerie : groupes par chantier et « Direction », messages directs, photos, documents, messages
  vocaux et APPELS vocaux. La hiérarchie s'applique (un ouvrier n'écrit pas directement au DG).
  Comme WhatsApp (v0.19) : appui long (ou bouton ⌄) sur un message pour Réagir, Répondre (citation),
  Copier, Transférer (5 conversations au plus), Important (étoile), Épingler (3 au plus), Modifier
  (15 minutes), Infos (lu / distribué), Supprimer pour moi, Supprimer pour tous (48 heures).
  Coches : ✓ envoyé, ✓✓ gris distribué, ✓✓ bleu lu. Loupe : recherche dans la conversation.
  Chiffrement de bout en bout (cadenas) : le serveur ne peut pas lire les messages ni les fichiers ;
  le bouclier affiche un code de sécurité à comparer entre les deux téléphones. Un nouvel appareil
  ne lit pas les anciens messages chiffrés (comme WhatsApp).
- Historique (DG, DAF, comptable) : journal de qui a fait quoi, et journal du serveur.
- Comptes utilisateurs (DG) : créer un compte (mot de passe temporaire), changer rôle / chantiers,
  désactiver un compte (ses données sont effacées de son téléphone), réinitialiser un mot de passe.
  Accès support : le DG accepte ou refuse les demandes d'accès des concepteurs ; l'accès expire seul.
- Mon compte : changer son mot de passe, double authentification, connexion rapide, synchronisation,
  thème clair / sombre, se déconnecter, changer d'entreprise, version de l'application.
- Documents (tout le personnel, selon le niveau d'accès de chaque dossier : tous, direction, finances, chantier) :
  contrats, plans, PV, archives. Gérer (dossiers, envoi, renommer, déplacer, archiver) : DG, DAF, comptable,
  secrétaire, directeurs ; le conducteur, le chef de chantier et le QHSE déposent dans les dossiers de LEURS
  chantiers ; seul le DG supprime définitivement. Réseau nécessaire ; un fichier s'ouvre par un lien de 5 minutes.
- Ventes (produits de l'entreprise : poteaux en béton, buses, pavés...) : mêmes identifiants, accès réservé.
  Circuit : devis → commande (le client confirme) → bon de livraison → facture → encaissements.
  Devis, commandes, factures, clients, tarifs, bons de livraison : commercial et DG. Encaissements (espèces,
  virement, Mobile Money, chèque) : comptable, DAF, DG. Le DAF et le comptable voient tout ; le DG règle le taux
  de TVA (19,25 % par défaut) et les mentions des factures.
  Le magasinier et le responsable de production voient les livraisons et le stock des produits finis SANS
  AUCUN prix ; le magasin confirme la livraison (les produits sortent du stock). Production : responsable de
  production, magasinier, DG ; ajustement d'inventaire justifié : responsable de production, DG.
  Les numéros (DEV-, CMD-, BL-, FAC-année-0001) sont donnés par le serveur, sans trou. Une facture émise ne se
  modifie plus et ne s'annule pas (il faudrait un avoir). Un encaissement ne dépasse pas le reste à payer ;
  seuls le DG ou le DAF peuvent l'annuler (erreur de saisie). Bouton « Imprimer / PDF » sur chaque pièce.
- Assistant IA : cet assistant. Il explique les chiffres et l'utilisation ; il ne modifie jamais rien.

## Problèmes fréquents
- « Je ne vois pas un chantier » : il faut être affecté au chantier (demander au DG ou au directeur des travaux) ;
  après l'affectation, il apparaît automatiquement (réseau nécessaire).
- « Je ne peux pas valider une demande » : montant au-dessus de votre seuil, ou rôle non autorisé.
- « Ma saisie n'apparaît pas chez les autres » : vérifier le réseau puis « Synchroniser maintenant » (Mon compte).
- « Modification refusée par le serveur » : la règle (droit, seuil, circuit d'achat) ne le permet pas ;
  l'écran revient à la version du serveur.
- « Démarrage impossible » : toucher « Réparer » (les données envoyées au serveur ne sont pas perdues).
- « Nouvelle version disponible » : toucher le bandeau pour mettre à jour.
- Appel vocal sans son : autoriser le micro dans le navigateur ; écho : ne pas être dans la même pièce.
`;
