"""
scripts/generer-pdf-presentation.py — Fabrique la PRÉSENTATION du projet (environ 1500 mots, 5 pages).

Utilisation (depuis la racine du projet, Python 3 + reportlab) :
    python3 scripts/generer-pdf-presentation.py

Écrit docs/Presentation_Build_Tracking_Pro.pdf. Aucun secret, données fictives.
"""
import datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.fonts import addMapping
D='/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Sans',D+'DejaVuSans.ttf')); pdfmetrics.registerFont(TTFont('Sans-B',D+'DejaVuSans-Bold.ttf'))
addMapping('Sans',0,0,'Sans'); addMapping('Sans',1,0,'Sans-B')
ENCRE=colors.HexColor('#0f1b2d'); ACCENT=colors.HexColor('#e8590c'); DOUX=colors.HexColor('#5b6574'); FILET=colors.HexColor('#d9dde3'); FOND=colors.HexColor('#f4f5f7')
S=lambda n,**k: ParagraphStyle(n,fontName=k.pop('font','Sans'),fontSize=k.pop('size',10),leading=k.pop('leading',14.5),textColor=k.pop('color',ENCRE),**k)
T=S('t',font='Sans-B',size=24,leading=29); ST=S('st',size=12,color=DOUX,leading=16,spaceAfter=14)
H=S('h',font='Sans-B',size=13,leading=17,color=ACCENT,spaceBefore=12,spaceAfter=5,keepWithNext=1)
C=S('c',spaceAfter=6,alignment=4); PU=S('pu',leftIndent=12,spaceAfter=3,alignment=4)
CE=S('ce',size=8.8,leading=11.5); CH=S('ch',font='Sans-B',size=8.8,leading=11.5,color=colors.white)
h=[]
def p(t): h.append(Paragraph(t,C))
def t(x): h.append(Paragraph(x,H))
def pu(*l):
    for x in l: h.append(Paragraph(x,PU,bulletText='•'))
def num(*l):
    for i,x in enumerate(l,1): h.append(Paragraph(x,PU,bulletText=f'{i}.'))
h+= [Paragraph('Build Tracking Pro',T), Paragraph('Présentation du projet — application de suivi de chantier pour les entreprises BTP du Cameroun',ST)]
t('Le besoin')
p("Dans le bâtiment et les travaux publics au Cameroun, une grande partie du suivi des chantiers passe encore par des cahiers, des appels et des messages WhatsApp dispersés. Le chef de chantier note les sacs de ciment sortis sur un carnet. Le conducteur de travaux reçoit les demandes d'achat par téléphone. La direction découvre souvent un dépassement de budget trop tard, quand l'argent est déjà dépensé. Les informations se perdent, les écarts entre ce qui a été commandé et ce qui a été livré passent inaperçus, et personne ne peut dire avec certitude qui a décidé quoi, ni quand.")
p("Build Tracking Pro est né pour régler ce problème. C'est une application de suivi de chantier pensée pour les entreprises BTP camerounaises. L'entreprise pilote est SCCP, qui sert de terrain d'essai avant une ouverture à d'autres sociétés. L'objectif est simple : que l'outil soit <b>plus rapide qu'un cahier</b>, qu'il fonctionne <b>même sans réseau</b> et qu'il donne à la direction une vision fidèle et à jour de chaque chantier.")
t('Une application qu\'on installe comme une appli, sans store')
p("Build Tracking Pro est une application web installable (PWA). On l'ouvre dans le navigateur du téléphone, puis on l'ajoute à l'écran d'accueil, où elle se comporte comme une vraie application. Il n'y a pas besoin de passer par le Play Store ou l'App Store. Elle fonctionne aussi sur tablette et sur ordinateur.")
p("Son point fort est le <b>travail hors ligne</b>, indispensable sur des chantiers où le réseau est faible ou absent. Toute l'application est gardée sur l'appareil. Les saisies sont enregistrées localement, dans une copie chiffrée, puis envoyées automatiquement au serveur dès que le réseau revient. Un badge indique en permanence si tout est synchronisé. Si le serveur refuse une saisie, par exemple parce qu'un droit a été retiré entre-temps ou qu'un collègue a modifié la même donnée, la personne est prévenue et sa copie locale est corrigée.")
p("Le code est écrit en JavaScript simple, sans framework, et commenté en français clair. Ce choix est volontaire : une petite équipe qui apprend peut le comprendre et le faire évoluer.")
t('Plusieurs entreprises, des données séparées')
p("Chaque entreprise cliente possède un <b>code entreprise</b>. À la première ouverture, on saisit ce code, puis on se connecte avec son identifiant. Les données de chaque entreprise sont strictement séparées : sur le serveur, chaque ligne porte le code de son entreprise, et des règles de sécurité empêchent toute lecture d'une entreprise à l'autre.")
p("Il existe deux serveurs distincts, hébergés chez Supabase à Paris :")
pu("un serveur de <b>production</b>, pour les vraies données ;","un serveur de <b>démonstration</b>, avec une entreprise fictive « DEMO » qui sert aux formations, aux présentations et aux tests.")
p("Les deux ne se mélangent jamais.")
t('Les modules')
p("<b>Le tableau de bord.</b> C'est l'écran de la direction. Un bandeau résume la situation de l'entreprise et des alertes défilent : chantier qui dépasse son budget, stock bas, demandes d'achat en attente. Les indicateurs sont présentés chantier par chantier et peuvent être exportés vers Excel.")
p("<b>Les chantiers.</b> Chaque chantier a sa fiche :")
pu("un budget découpé en lignes, qu'on peut importer depuis un modèle Excel ;","les dépenses et l'avancement ;","des étapes de construction planifiées ;","l'équipe affectée.")
p("Les marges et le montant du marché, informations sensibles, ne sont visibles que par le DG, la DAF et le comptable.")
p("<b>Les achats et les stocks.</b> C'est le cœur du contrôle des coûts. Le circuit est complet :")
num("Un chef de chantier ou un magasinier fait une demande d'achat.","Elle est validée selon son montant. Le conducteur valide jusqu'à 500 000 FCFA, le directeur des travaux jusqu'à 2 millions, le directeur technique jusqu'à 5 millions, la DAF et le DG sans limite. Au-delà de son seuil, la décision remonte automatiquement.","Le responsable des achats passe la commande.","À la réception, on saisit la quantité réellement livrée, et l'écart avec la commande s'affiche immédiatement.")
p("Le stock n'est jamais saisi directement : il est <b>calculé</b> à partir des entrées et des sorties, ce qui rend chaque sac de ciment traçable.")
p("<b>Les rapports journaliers.</b> Le chef de chantier fait son rapport du jour en moins de deux minutes : météo, effectif, travaux réalisés et photos. Les photos s'ouvrent en grand dans une visionneuse, et l'auteur ainsi que son poste sont affichés.")
p("<b>Les signalements.</b> Un membre de l'équipe peut signaler un problème de sécurité, de qualité ou un incident. Le responsable QHSE et les responsables concernés le traitent jusqu'à sa clôture.")
p("<b>Les ventes.</b> Certaines entreprises du BTP fabriquent aussi des produits : parpaings, agglos, etc. Le module Ventes suit tout le circuit commercial : devis, commande du client, bon de livraison qui fait sortir les produits du stock, facture avec TVA, puis encaissement.")
pu("Les numéros des documents sont attribués par le serveur, pour éviter les doublons entre téléphones.","Le magasin et la production voient les quantités, mais jamais les prix.")
p("<b>Les documents.</b> Un gestionnaire de fichiers permet de ranger les documents de l'entreprise dans des dossiers, de les déposer, de les consulter et d'en contrôler l'accès.")
p("<b>La messagerie et les appels.</b> Les équipes échangent en conversations directes ou en groupes, avec pièces jointes. La dernière version reprend l'essentiel des fonctions de WhatsApp :")
pu("répondre en citant un message, réagir avec un emoji, transférer ;","modifier un message pendant 15 minutes, supprimer pour soi ou pour tout le monde pendant 48 heures ;","épingler jusqu'à trois messages, marquer des messages importants, chercher dans une conversation ;","coches de réception et de lecture (✓, ✓✓, ✓✓ bleu).")
p("Les appels vocaux passent directement de téléphone à téléphone.")
p("<b>L'assistant IA.</b> Une petite boule d'aide répond aux questions sur l'utilisation de l'application et résume les chiffres que la personne a le droit de voir. Il est <b>gratuit</b>, car il utilise l'offre gratuite de Cloudflare Workers AI. Il ne peut rien modifier, et il ne voit jamais plus que ce que voit la personne qui l'interroge.")
t('Qui voit quoi : dix-sept rôles')
p("L'application distingue dix-sept rôles qui reflètent l'organisation réelle d'une entreprise BTP :")
rows=[['Pôle','Rôles'],['Direction','DG, DAF, comptable, secrétaire'],['Production','directeur technique, directeur des travaux, conducteur de travaux, chef de chantier, responsable QHSE, équipe de chantier'],['Logistique','responsable des achats, magasinier, responsable du matériel'],['Ventes','commercial, responsable de production'],['Technique','maintenance, concepteurs de l\'application']]
tb=Table([[Paragraph(c,CH if i==0 else CE) for c in r] for i,r in enumerate(rows)],colWidths=[30*mm,140*mm])
tb.setStyle(TableStyle([('GRID',(0,0),(-1,-1),0.4,FILET),('BACKGROUND',(0,0),(-1,0),ENCRE),('BACKGROUND',(0,2),(-1,2),FOND),('BACKGROUND',(0,4),(-1,4),FOND),('VALIGN',(0,0),(-1,-1),'TOP'),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]))
h+=[tb,Spacer(1,6)]
p("Une quarantaine de droits précisent qui peut faire quoi : voir le tableau de bord, valider un achat, encaisser une facture, gérer les comptes, etc. Ces droits sont définis à un seul endroit du code, et <b>les mêmes règles sont appliquées par le serveur</b>. C'est essentiel : cacher un bouton sur l'écran ne protège rien, puisqu'un téléphone modifié pourrait l'afficher quand même. C'est donc le serveur qui refuse réellement les actions interdites.")
p("Quelques règles importantes :")
pu("Les personnes de terrain ne voient que <b>les chantiers auxquels elles sont affectées</b>. Si la direction change une affectation, le téléphone de la personne se met à jour en temps réel.","Le magasinier gère uniquement le stock. Il ne voit ni le budget, ni les dépenses générales, ni les montants des achats.","L'équipe de chantier ne voit aucun montant.")
p("Les concepteurs de l'application n'ont <b>aucun accès</b> aux données des entreprises clientes. Pour intervenir, ils doivent demander un accès support avec un motif. Le DG de l'entreprise l'accorde pour une durée limitée (1 à 72 heures), peut le retirer à tout moment, et tout est enregistré dans un journal.")
t('La sécurité')
p("La sécurité a fait l'objet d'un audit, puis de plusieurs séries de corrections.")
p("<b>Comptes et connexion</b>")
pu("Pas d'inscription libre : c'est la direction qui crée les comptes.","Les mots de passe doivent être solides. Un mot de passe temporaire doit être changé à la première connexion.","Après cinq échecs, le compte est bloqué.","Une protection anti-robot (Cloudflare Turnstile) filtre les tentatives automatiques.","La double authentification, avec un code à six chiffres, est obligatoire pour les comptes techniques et proposée à tous les autres.","Un code PIN ou l'empreinte digitale permet de déverrouiller rapidement l'application. Le mot de passe reste redemandé au moins une fois par semaine.")
p("<b>Sur le téléphone</b>")
pu("La copie hors ligne est chiffrée.","Elle est effacée à la déconnexion ou si le compte est désactivé.","Elle devient inutilisable après 72 heures sans contact avec le serveur.")
p("<b>Dans la messagerie</b>")
pu("Les messages et les pièces jointes sont <b>chiffrés de bout en bout</b> : chiffrés sur le téléphone de l'expéditeur, ils ne sont lisibles que sur les appareils des destinataires. Le serveur ne stocke que du contenu illisible.","Un code de sécurité de soixante chiffres permet de vérifier qu'on parle bien à la bonne personne, comme sur WhatsApp.","Les appels sont eux aussi chiffrés de téléphone à téléphone.")
p("<b>Traçabilité et sauvegardes</b>")
pu("Un journal d'audit, impossible à modifier, enregistre chaque création, modification ou suppression, avec l'ancienne et la nouvelle valeur.","Une sauvegarde chiffrée est faite chaque nuit en Europe. Ses copies ne peuvent pas être effacées pendant trente jours.")
p("Le dossier technique compare honnêtement ce niveau à celui d'applications connues. Pour un logiciel de gestion de chantier, la protection est supérieure à la moyenne, notamment sur le chiffrement de la messagerie et le contrôle d'accès fin. Il reste toutefois des écarts :")
pu("par rapport à WhatsApp et Signal : pas de protocole « double ratchet », qui protège les anciens messages si une clé est volée, et pas de messages éphémères ;","par rapport aux logiciels du marché : pas encore de test d'intrusion externe ni de certification.")
t('Les tests')
p("Dix-sept suites de tests automatiques pilotent un vrai navigateur pour vérifier l'application de bout en bout :")
pu("certaines tournent sans serveur, avec l'entreprise fictive ;","d'autres utilisent le serveur de démonstration, jamais la production.")
p("Elles vérifient les parcours de chaque rôle, le respect des droits, les refus du serveur face aux tentatives de fraude, le chiffrement réel de la messagerie entre deux comptes, les ventes, les mises à jour et le fonctionnement hors ligne. Le test principal compte à lui seul 178 vérifications.")
p("Des scénarios manuels sont aussi prévus pour les essais sur le terrain avec les équipes de SCCP, avec une grille à cocher par rôle. Par exemple :")
pu("faire le rapport du jour en moins de deux minutes ;","réceptionner une livraison incomplète et constater l'écart ;","refaire les saisies en mode avion puis vérifier la synchronisation.")
t('Où en est le projet')
p("La version 0.19, fusionnée le 3 décembre 2026, contient tous les modules décrits ci-dessus. Les tests de cette session ont tous réussi. La production a reçu toutes les mises à jour du serveur.")
p("Plusieurs étapes restent à mener avant d'accueillir les vraies données à grande échelle :")
pu("un test d'intrusion par un spécialiste extérieur ;","un avis juridique sur la loi camerounaise de 2024 relative aux données personnelles ;","le passage à l'offre payante de Supabase, d'environ 25 dollars par mois, pour des sauvegardes et des sessions mieux maîtrisées ;","un dépôt de code privé, avec un hébergement sur Cloudflare Pages ;","la signature de la charte de sécurité par toute l'équipe.")
p("À plus long terme, la messagerie pourrait adopter le protocole complet de Signal, et l'assistant IA pourrait évoluer vers un modèle plus puissant quand le budget le permettra.")
p("Le dossier technique PDF (docs/Dossier_technique_Build_Tracking_Pro.pdf) détaille tout cela avec des schémas, les processus, la matrice complète des droits et les actions de test.")
date=datetime.date.today().strftime('%d/%m/%Y')
def pied(c,d):
    c.saveState(); w,hh=A4
    c.setStrokeColor(ACCENT); c.setLineWidth(2); c.line(20*mm,hh-13*mm,w-20*mm,hh-13*mm)
    c.setFont('Sans',7.5); c.setFillColor(DOUX)
    c.drawString(20*mm,10*mm,f'Build Tracking Pro — Présentation du projet — {date}'); c.drawRightString(w-20*mm,10*mm,f'Page {d.page}')
    c.restoreState()
doc=SimpleDocTemplate('docs/Presentation_Build_Tracking_Pro.pdf',pagesize=A4,leftMargin=20*mm,rightMargin=20*mm,topMargin=20*mm,bottomMargin=18*mm,title='Build Tracking Pro — Présentation du projet',author='Build Tracking Pro')
doc.build(h,onFirstPage=pied,onLaterPages=pied)
