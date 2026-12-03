"""
scripts/generer-pdf-dossier.py — Fabrique le DOSSIER TECHNIQUE de Build Tracking Pro (PDF).

Contenu : architecture, schéma des données, processus métier, matrice des droits et accès,
fonctionnalités, comparaison de sécurité avec des applications connues, actions de test.

Utilisation (depuis la racine du projet, Python 3 + reportlab) :
    pip install reportlab
    python3 scripts/generer-pdf-dossier.py

Écrit docs/Dossier_technique_Build_Tracking_Pro.pdf.
AUCUN secret ni mot de passe dans ce document : il peut être publié.
La matrice des droits est LUE dans js/auth.js : elle reste donc exacte après chaque changement.
Police : DejaVu Sans (installée sur la plupart des Linux ; sinon adapter le chemin D ci-dessous).
"""
import re, datetime
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Table, TableStyle,
                                PageBreak, KeepTogether, NextPageTemplate)
from reportlab.graphics.shapes import Drawing, Rect, String, Line, Polygon
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.fonts import addMapping

D = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Sans', D + 'DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('Sans-B', D + 'DejaVuSans-Bold.ttf'))
pdfmetrics.registerFont(TTFont('Mono', D + 'DejaVuSansMono.ttf'))
addMapping('Sans', 0, 0, 'Sans'); addMapping('Sans', 1, 0, 'Sans-B')

# Couleurs de la charte (identiques au PDF des identifiants)
ENCRE = colors.HexColor('#0f1b2d'); ACCENT = colors.HexColor('#e8590c'); DOUX = colors.HexColor('#5b6574')
FILET = colors.HexColor('#d9dde3'); FOND = colors.HexColor('#f4f5f7'); ALERTE = colors.HexColor('#fff2d9')
VERT = colors.HexColor('#2b8a3e'); VERT_FOND = colors.HexColor('#e6f4ea'); ROUGE = colors.HexColor('#c92a2a')
BLEU_FOND = colors.HexColor('#e7f0fb')

# ---------- Lecture de la version et des droits dans le code (source unique) ----------
version = re.search(r"VERSION_APP\s*=\s*'([^']+)'", open('js/version.js').read()).group(1)
auth = open('js/auth.js', encoding='utf-8').read()
ROLES = re.findall(r"^\s*(\w+):\s*\{\s*libelle:\s*'((?:[^'\\]|\\.)*)',\s*pole:\s*'([^']+)'", auth, re.M)
ROLES = [(c, l.replace("\\'", "'"), p) for c, l, p in ROLES]
bloc = auth[auth.index('const DROITS = {'):]
bloc = bloc[:bloc.index('\n};')]
DROITS = []  # (action, [rôles])
for m in re.finditer(r"^\s*(\w+):\s*\[([^\]]*)\]", bloc, re.M):
    DROITS.append((m.group(1), re.findall(r"'(\w+)'", m.group(2))))
SEUILS = dict(re.findall(r"^\s*(\w+):\s*([\d_]+|Infinity),", auth[auth.index('SEUILS_VALIDATION'):], re.M)[:5])

# ---------- Styles ----------
S = lambda name, **k: ParagraphStyle(name, fontName=k.pop('font', 'Sans'), fontSize=k.pop('size', 9.5),
                                     leading=k.pop('leading', 13), textColor=k.pop('color', ENCRE), **k)
titre = S('t', font='Sans-B', size=24, leading=29)
sous = S('s', size=11, color=DOUX, leading=15)
h1 = S('h1', font='Sans-B', size=15, leading=19, spaceBefore=4, spaceAfter=8, color=ACCENT)
h2 = S('h2', font='Sans-B', size=11.5, leading=15, spaceBefore=9, spaceAfter=4)
corps = S('c', spaceAfter=4)
puce = S('pu', leftIndent=10, bulletIndent=0, spaceAfter=2)
petit = S('p', size=8, leading=10.5, color=DOUX)
cell = S('cell', size=7.8, leading=9.8)
cellB = S('cellB', font='Sans-B', size=7.8, leading=9.8)
entete = S('eh', font='Sans-B', size=7.8, leading=9.8, color=colors.white)

P = lambda t, st=corps: Paragraph(t, st)
def puces(items): return [Paragraph(i, puce, bulletText='•') for i in items]

def tableau(lignes, largeurs, entete_ok=True, zebre=True, taille=None):
    """Tableau standard : 1re ligne = en-tête sur fond encre."""
    donnees = []
    for i, l in enumerate(lignes):
        st = entete if (i == 0 and entete_ok) else cell
        donnees.append([c if not isinstance(c, str) else Paragraph(c, st) for c in l])
    t = Table(donnees, colWidths=largeurs, repeatRows=1 if entete_ok else 0)
    style = [('GRID', (0, 0), (-1, -1), 0.4, FILET), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
             ('LEFTPADDING', (0, 0), (-1, -1), 4), ('RIGHTPADDING', (0, 0), (-1, -1), 4),
             ('TOPPADDING', (0, 0), (-1, -1), 3), ('BOTTOMPADDING', (0, 0), (-1, -1), 3)]
    if entete_ok: style.append(('BACKGROUND', (0, 0), (-1, 0), ENCRE))
    if zebre:
        for r in range(1 if entete_ok else 0, len(lignes)):
            if r % 2 == 0: style.append(('BACKGROUND', (0, r), (-1, r), FOND))
    t.setStyle(TableStyle(style))
    return t

def encadre(texte, fond=ALERTE, bord=ACCENT):
    t = Table([[Paragraph(texte, cell)]], colWidths=[170 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), fond), ('LINEBEFORE', (0, 0), (0, -1), 3, bord),
                           ('LEFTPADDING', (0, 0), (-1, -1), 8), ('TOPPADDING', (0, 0), (-1, -1), 6),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
    return t

# ---------- Petits schémas (boîtes et flèches) ----------
def boite(d, x, y, w, h, texte, fond=BLEU_FOND, bord=ENCRE, gras=False, taille=7.5):
    d.add(Rect(x, y, w, h, rx=4, ry=4, fillColor=fond, strokeColor=bord, strokeWidth=0.8))
    lignes = texte.split('\n')
    y0 = y + h / 2 + (len(lignes) - 1) * (taille + 1.5) / 2 - taille / 3
    for i, l in enumerate(lignes):
        d.add(String(x + w / 2, y0 - i * (taille + 1.5), l, fontName='Sans-B' if (gras or i == 0) else 'Sans',
                     fontSize=taille, fillColor=ENCRE, textAnchor='middle'))

def fleche(d, x1, y1, x2, y2, couleur=ACCENT, texte=None):
    d.add(Line(x1, y1, x2, y2, strokeColor=couleur, strokeWidth=1.1))
    import math
    a = math.atan2(y2 - y1, x2 - x1); L = 5
    d.add(Polygon([x2, y2, x2 - L * math.cos(a - 0.45), y2 - L * math.sin(a - 0.45),
                   x2 - L * math.cos(a + 0.45), y2 - L * math.sin(a + 0.45)], fillColor=couleur, strokeColor=couleur))
    if texte:
        d.add(String((x1 + x2) / 2 + 3, (y1 + y2) / 2 + 3, texte, fontName='Sans', fontSize=6.5, fillColor=DOUX))

def flux(etapes, largeur=480, h=40, legende=None, fond=BLEU_FOND):
    """Processus horizontal sur une ou deux lignes (retour à la ligne en serpentin)."""
    par_ligne = min(len(etapes), 5)
    lignes = (len(etapes) + par_ligne - 1) // par_ligne
    ecart = 18; w = (largeur - ecart * (par_ligne - 1)) / par_ligne
    H = lignes * h + (lignes - 1) * 22 + 6
    d = Drawing(largeur, H)
    pos = []
    for i, e in enumerate(etapes):
        r, c = divmod(i, par_ligne)
        if r % 2 == 1: c = par_ligne - 1 - c  # serpentin
        x = c * (w + ecart); y = H - (r + 1) * h - r * 22 - 3
        f = e[1] if isinstance(e, tuple) else fond
        boite(d, x, y, w, h, e[0] if isinstance(e, tuple) else e, fond=f)
        pos.append((x, y, r))
    for i in range(len(pos) - 1):
        (x1, y1, r1), (x2, y2, r2) = pos[i], pos[i + 1]
        if r1 == r2:
            if x2 > x1: fleche(d, x1 + w, y1 + h / 2, x2, y2 + h / 2)
            else: fleche(d, x1, y1 + h / 2, x2 + w, y2 + h / 2)
        else: fleche(d, x1 + w / 2, y1, x2 + w / 2, y2 + h)
    return d

# ======================================================================================
histoire = []
aujourd = datetime.date.today().strftime('%d/%m/%Y')

# ---------- Couverture ----------
histoire += [Spacer(1, 45 * mm), P('Build Tracking Pro', titre),
             P('Dossier technique : architecture, données, processus, droits, sécurité et tests', sous),
             Spacer(1, 8 * mm),
             tableau([['Élément', 'Valeur'],
                      ['Version de l\'application', version],
                      ['Date du dossier', aujourd],
                      ['Entreprise pilote', 'SCCP (bâtiment et travaux publics, Cameroun)'],
                      ['Serveurs', 'Supabase production et Supabase démonstration (séparés, région Paris)'],
                      ['Données de ce dossier', 'Fictives uniquement (entreprise DEMO). Aucun mot de passe, aucune clé.']],
                     [55 * mm, 115 * mm]),
             Spacer(1, 10 * mm),
             P('<b>Sommaire</b>', h2)]
sommaire = ['1. Vue d\'ensemble et architecture', '2. Schéma des données', '3. Processus métier',
            '4. Rôles, droits et accès', '5. Fonctionnalités par module', '6. Sécurité : mesures en place',
            '7. Comparaison de sécurité avec des applications connues', '8. Actions de test',
            '9. Limites connues et prochaines étapes']
histoire += puces(sommaire)
histoire.append(PageBreak())

# ---------- 1. Architecture ----------
histoire += [P('1. Vue d\'ensemble et architecture', h1),
             P('Build Tracking Pro est une <b>application web installable</b> (PWA) qui fonctionne sur téléphone, '
               'tablette et ordinateur, <b>même sans réseau</b>. Elle suit les chantiers (budget, dépenses, achats, '
               'stocks, rapports, signalements), les ventes des produits de l\'entreprise, les documents, et offre une '
               'messagerie et des appels internes. Chaque entreprise cliente a ses propres données, séparées par un '
               '<b>code entreprise</b>.')]
d = Drawing(480, 250)
boite(d, 0, 195, 150, 50, 'Téléphone / ordinateur\nApplication (PWA)\nécrans js/views/*.js', fond=VERT_FOND)
boite(d, 0, 120, 150, 50, 'Copie hors ligne\nIndexedDB chiffrée AES-256\n+ file de synchronisation', fond=VERT_FOND)
boite(d, 0, 45, 150, 50, 'Clés de l\'appareil\nchiffrement de bout en bout\n(non exportables)', fond=VERT_FOND)
fleche(d, 75, 195, 75, 170); fleche(d, 75, 120, 75, 95)
boite(d, 200, 175, 130, 70, 'Supabase (Paris)\nConnexion + double auth.\nBase PostgreSQL + RLS\nStockage privé · Temps réel')
boite(d, 200, 85, 130, 60, 'Fonctions serveur\ngerer-comptes · code-entreprise\nassistant-ia · serveurs-appel')
boite(d, 370, 195, 110, 50, 'Cloudflare\nTurnstile (anti-robot)\nTURN (relais d\'appel)', fond=ALERTE)
boite(d, 370, 120, 110, 50, 'Cloudflare Workers AI\nassistant IA gratuit\n(sans outils)', fond=ALERTE)
boite(d, 370, 45, 110, 50, 'Cloudflare R2 (Europe)\nsauvegarde chiffrée\nchaque nuit', fond=ALERTE)
fleche(d, 150, 220, 200, 215, texte='HTTPS'); fleche(d, 150, 140, 200, 195, texte='synchro')
fleche(d, 265, 175, 265, 145); fleche(d, 330, 120, 370, 145); fleche(d, 330, 220, 370, 220)
fleche(d, 330, 100, 370, 75, texte='GitHub Actions')
boite(d, 200, 5, 130, 45, 'Autre téléphone\nvoix WebRTC chiffrée\nde bout en bout', fond=VERT_FOND)
fleche(d, 150, 60, 200, 30, couleur=VERT, texte='appel')
histoire += [d, P('Figure 1 — Architecture générale. En vert : ce qui reste sur les appareils.', petit), Spacer(1, 4)]
histoire += [P('Couches du code', h2),
             tableau([['Couche', 'Fichiers', 'Rôle'],
                      ['Écrans', 'js/views/*.js', 'Affichent et branchent les boutons ; ne parlent jamais directement à la base'],
                      ['Accès aux données', 'js/store.js, js/db.js, js/sync.js', 'Enregistre, date, signe, journalise, met en file et synchronise'],
                      ['Règles métier', 'js/metier.js, js/ventes-metier.js', 'Budget, stock calculé à partir des mouvements, alertes, réceptions, factures'],
                      ['Droits', 'js/auth.js (DROITS, SEUILS_VALIDATION)', 'Source unique côté écran ; les mêmes règles sont vérifiées par le serveur'],
                      ['Messagerie', 'js/messagerie*.js, js/e2e.js', 'Conversations, pièces jointes, chiffrement de bout en bout, accusés'],
                      ['Serveur', 'supabase/migrations/0001 à 0015, supabase/functions/*', 'Tables, règles RLS, fonctions de contrôle, fonctions serveur'],
                      ['Hors ligne', 'sw.js (service worker)', 'Garde l\'application sur l\'appareil ; version ' + version]],
                     [30 * mm, 55 * mm, 85 * mm]),
             P('Règle d\'or : <b>cacher un bouton ne protège rien</b>. La protection réelle est sur le serveur '
               '(règles RLS de PostgreSQL et fonctions qui refusent les écritures interdites).', corps),
             PageBreak()]

# ---------- 2. Schéma des données ----------
histoire += [P('2. Schéma des données', h1),
             P('Toutes les tables portent le <b>code de l\'entreprise</b> ; les règles RLS empêchent une entreprise de '
               'lire les données d\'une autre. Les modules métier (chantiers, budget, achats...) sont rangés dans une '
               'table unique <b>documents</b>, contrôlée enregistrement par enregistrement par une fonction serveur.')]
d = Drawing(480, 270)
boite(d, 180, 225, 120, 40, 'entreprises\ncode, nom, logo, couleurs', fond=ALERTE)
boite(d, 180, 160, 120, 45, 'profils\nrôle, chantiers, actif,\ndouble auth., poste')
fleche(d, 240, 205, 240, 225)
boite(d, 0, 160, 140, 45, 'documents\ncollection + id + chantier\ndonnées JSON, version')
boite(d, 0, 95, 140, 45, 'fichiers + stockage privé\ngestionnaire de documents\nde l\'entreprise')
boite(d, 0, 30, 140, 45, 'numeros_ventes\nnumérotation serveur\n(DV, BC, BL, FA)')
for y in (182, 117, 52): fleche(d, 140, y, 180, 182 if y == 182 else 170)
boite(d, 340, 175, 140, 45, 'conversations\ndirectes et groupes')
boite(d, 340, 115, 140, 45, 'messages\ntexte ou chiffré, réponse,\nmodifié, supprimé, épinglé')
boite(d, 340, 55, 140, 45, 'lectures · receptions\nreactions\n(accusés ✓✓ et emojis)')
boite(d, 340, 0, 140, 40, 'cles_appareils\nclé publique par appareil')
fleche(d, 410, 175, 410, 160); fleche(d, 410, 115, 410, 100); fleche(d, 300, 182, 340, 197)
fleche(d, 300, 170, 340, 20)
boite(d, 180, 85, 120, 50, 'journal_audit\njournal_securite\n(non modifiables)', fond=FOND)
boite(d, 180, 20, 120, 50, 'appels · acces_support\nia_usage', fond=FOND)
fleche(d, 240, 160, 240, 135)
histoire += [d, P('Figure 2 — Tables principales et leurs liens (simplifié).', petit), Spacer(1, 4)]
histoire += [P('Collections de la table « documents »', h2),
             tableau([['Domaine', 'Collections', 'Qui peut lire (résumé)'],
                      ['Chantiers', 'chantiers, lignesBudget, depenses, marges, etapes', 'Personnes affectées au chantier ; marges : DG, DAF, comptable'],
                      ['Achats et stocks', 'demandes d\'achat, articles, mouvements de stock', 'Selon le chantier ; montants cachés au magasinier'],
                      ['Terrain', 'rapports (avec photos), signalements', 'Équipe du chantier, QHSE, direction'],
                      ['Ventes', 'clients, produits, devis, commandes, livraisons, factures, paiements', 'Commercial, DG, DAF, comptable ; production et magasin sans prix'],
                      ['Paramètres', 'parametres de l\'entreprise', 'Toute l\'entreprise ; modification : DG']],
                     [30 * mm, 70 * mm, 70 * mm]),
             P('Historique des migrations du serveur', h2),
             tableau([['N°', 'Contenu']] + [[n, c] for n, c in [
                 ('0001', 'Structure : entreprises, profils, conversations, messages, lectures'),
                 ('0002–0004', 'Concepteurs, filiales, messagerie de groupe, appels et relais'),
                 ('0005–0006', 'Audit de sécurité lot 1 : journal d\'audit, accès support, double authentification au choix'),
                 ('0007–0008', 'Modules métier contrôlés par le serveur, anti-robot du code entreprise'),
                 ('0009–0011', 'Assistant IA gratuit, quotas, respect des droits du rôle'),
                 ('0012–0013', 'Magasinier limité au stock, étapes, gestionnaire de fichiers de l\'entreprise'),
                 ('0014', 'Ventes : devis, commandes, livraisons, factures, encaissements'),
                 ('0015', 'Messagerie type WhatsApp : clés des appareils, réactions, accusés, modification, suppression pour tous, épinglage')]],
                     [22 * mm, 148 * mm]),
             PageBreak()]

# ---------- 3. Processus ----------
histoire += [P('3. Processus métier', h1),
             P('Chaque étape ci-dessous est enregistrée, datée, signée par son auteur et inscrite au journal d\'audit.')]
procs = [
    ('3.1 Achat de matériaux (de la demande au stock)', [
        'Demande d\'achat\nchef, conducteur,\nmagasinier...', 'Validation\nselon le montant\n(seuils)', 'Commande\nresp. achats,\nmagasinier',
        'Réception\nquantité réelle,\nécart affiché', ('Stock + dépense\ncalculés\nautomatiquement', VERT_FOND)],
     'Seuils de validation : conducteur ≤ 500 000 FCFA ; directeur des travaux ≤ 2 M ; directeur technique ≤ 5 M ; '
     'DAF et DG sans limite. Au-dessus du seuil, la décision remonte. Le stock n\'est jamais saisi directement.'),
    ('3.2 Rapport journalier de chantier', [
        'Ouvrir le rapport\ndu jour', 'Météo, effectif,\ntravaux réalisés', 'Photos\n(compressées)', 'Enregistrer\nmême hors ligne',
        ('Synchronisé\nau retour\ndu réseau', VERT_FOND)], 'Objectif terrain : moins de 2 minutes.'),
    ('3.3 Signalement (sécurité, qualité, incident)', [
        'Signalement\npar l\'équipe\nou le chef', 'Notification\nQHSE et\nresponsables', 'Traitement\nactions\ncorrectives', ('Clôture\ntracée', VERT_FOND)], None),
    ('3.4 Vente d\'un produit de l\'entreprise', [
        'Devis\n(commercial)', 'Commande\nclient', 'Bon de livraison\nsortie du stock\nproduits', 'Facture\nnuméro serveur\nTVA', ('Encaissement\nDAF, comptable\nou DG', VERT_FOND)],
     'Le magasin et la production voient les quantités, jamais les prix. Les numéros sont attribués par le serveur '
     '(pas de doublon entre téléphones).'),
    ('3.5 Connexion', [
        'Code entreprise\n+ anti-robot', 'Identifiant +\nmot de passe\n(5 échecs = blocage)', 'Double auth.\n(obligatoire pour\nconcepteurs)',
        'Droits chargés\nselon le rôle', ('Déverrouillage\nrapide : PIN,\nempreinte', VERT_FOND)],
     'Le déverrouillage rapide ne remplace pas la connexion : mot de passe redemandé au moins tous les 7 jours.'),
    ('3.6 Envoi d\'un message chiffré de bout en bout', [
        'Clés publiques\ndes appareils\ndes participants', 'Clé AES-256\naléatoire\npar message', 'Texte + fichiers\nchiffrés sur\nle téléphone',
        'Clé emballée\npour chaque\nappareil (ECDH)', ('Serveur : ne voit\nque du chiffré', VERT_FOND)],
     'Si un participant n\'a encore aucune clé, le message part en clair et s\'affiche « non chiffré ». '
     'Un code de sécurité (60 chiffres) permet de vérifier son interlocuteur, comme sur WhatsApp.'),
    ('3.7 Travail hors ligne et synchronisation', [
        'Saisie sans\nréseau', 'Copie locale\nchiffrée', 'File de\nsynchronisation', 'Retour du réseau\n(ou toutes\nles 30 s)', ('Serveur : contrôle\ndes droits, version,\nconflits', VERT_FOND)],
     'Si le serveur refuse (droit retiré, conflit de version), la personne est prévenue et la copie locale est corrigée.'),
]
for titre_p, etapes, note in procs:
    bloc_p = [P(titre_p, h2), flux(etapes)]
    if note: bloc_p.append(P(note, petit))
    histoire.append(KeepTogether(bloc_p))
histoire.append(NextPageTemplate('paysage'))
histoire.append(PageBreak())

# ---------- 4. Droits (page paysage) ----------
LIBELLES_DROITS = {
    'voirTableauBord': 'Voir le tableau de bord', 'voirTousChantiers': 'Voir tous les chantiers', 'voirMarges': 'Voir les marges',
    'voirBudget': 'Voir le budget', 'voirHistorique': 'Voir l\'historique (audit)', 'exporter': 'Exporter (Excel)',
    'creerChantier': 'Créer un chantier', 'gererEquipes': 'Gérer les équipes', 'modifierBudget': 'Modifier le budget',
    'supprimerBudget': 'Supprimer une ligne de budget', 'modifierAvancement': 'Modifier l\'avancement', 'planifierEtapes': 'Planifier les étapes',
    'saisirDepense': 'Saisir une dépense', 'voirAchatsStocks': 'Voir achats et stocks', 'creerDemandeAchat': 'Créer une demande d\'achat',
    'validerAchat': 'Valider un achat (seuil)', 'passerCommande': 'Passer commande', 'receptionner': 'Réceptionner',
    'mouvementStock': 'Mouvement de stock', 'gererArticles': 'Gérer le catalogue', 'rapportJournalier': 'Rapport journalier',
    'creerSignalement': 'Créer un signalement', 'traiterSignalement': 'Traiter un signalement', 'voirDocuments': 'Voir les documents',
    'gererDocuments': 'Gérer les documents', 'deposerDocumentsChantier': 'Déposer docs de chantier', 'supprimerDocuments': 'Supprimer des documents',
    'voirVentes': 'Voir les ventes', 'gererVentes': 'Gérer les ventes', 'encaisser': 'Encaisser', 'reglerVentes': 'Régler TVA / mentions',
    'voirStockProduits': 'Voir stock produits (sans prix)', 'gererProduits': 'Gérer les produits', 'saisirProduction': 'Saisir la production',
    'livrer': 'Confirmer une livraison', 'ajusterStockProduits': 'Ajuster le stock produits', 'gererComptes': 'Gérer les comptes',
    'gererEntreprise': 'Profil de l\'entreprise', 'maintenance': 'Console de maintenance', 'gererPlateforme': 'Gérer la plateforme',
}
ABR = {'dg': 'DG', 'daf': 'DAF', 'comptable': 'Cpt', 'secretaire': 'Sec', 'directeur_technique': 'DT', 'directeur_travaux': 'DTx',
       'conducteur': 'Cond', 'chef_chantier': 'Chef', 'qhse': 'QHSE', 'responsable_achats': 'RAch', 'magasinier': 'Mag',
       'responsable_materiel': 'RMat', 'commercial': 'Com', 'responsable_production': 'RProd', 'equipe': 'Éq',
       'developpeur': 'Dév', 'concepteur': 'Conc'}
codes = [r[0] for r in ROLES]
histoire.append(P('4. Rôles, droits et accès', h1))
histoire.append(P('Matrice lue automatiquement dans <font name="Mono">js/auth.js</font> (version ' + version + '). '
                  '● = autorisé. Le serveur applique les mêmes règles (RLS + fonctions) et, en plus, limite chaque personne '
                  'à <b>ses chantiers</b> lorsque son rôle n\'a pas « Voir tous les chantiers ».', petit))
sty_c = S('cc', size=6.3, leading=7.5, alignment=1)
sty_h = S('ch', font='Sans-B', size=6.3, leading=7.5, alignment=1, color=colors.white)
sty_g = S('cg', size=6.6, leading=7.8)
lignes = [[Paragraph('Action', S('a', font='Sans-B', size=6.6, leading=7.8, color=colors.white))] + [Paragraph(ABR.get(c, c), sty_h) for c in codes]]
for act, rs in DROITS:
    lignes.append([Paragraph(LIBELLES_DROITS.get(act, act), sty_g)] + [Paragraph('●' if c in rs else '', sty_c) for c in codes])
lw = 52 * mm; cw = (270 * mm - lw) / len(codes)
t = Table(lignes, colWidths=[lw] + [cw] * len(codes), repeatRows=1)
st = [('GRID', (0, 0), (-1, -1), 0.3, FILET), ('BACKGROUND', (0, 0), (-1, 0), ENCRE), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
      ('TOPPADDING', (0, 0), (-1, -1), 0.6), ('BOTTOMPADDING', (0, 0), (-1, -1), 0.6),
      ('LEFTPADDING', (0, 0), (-1, -1), 2), ('RIGHTPADDING', (0, 0), (-1, -1), 2)]
for r in range(1, len(lignes)):
    if r % 2 == 0: st.append(('BACKGROUND', (0, r), (-1, r), FOND))
t.setStyle(TableStyle(st))
histoire.append(t)
histoire.append(Spacer(1, 3))
histoire.append(P(' · '.join(f'<b>{ABR.get(c, c)}</b> = {l}' for c, l, _ in ROLES), petit))
histoire.append(NextPageTemplate('portrait'))
histoire.append(PageBreak())

histoire += [P('Règles d\'accès complémentaires (appliquées par le serveur)', h2)]
histoire += puces([
    '<b>Séparation des entreprises</b> : chaque ligne porte le code entreprise ; une personne ne lit que son entreprise.',
    '<b>Affectation aux chantiers</b> : conducteur, chef de chantier, magasinier, responsable du matériel et équipe ne voient que '
    'les chantiers auxquels ils sont affectés. Un changement d\'affectation arrive <b>en temps réel</b> sur le téléphone.',
    '<b>Magasinier</b> : gestion du stock seulement (entrées, sorties, réceptions, commandes, catalogue) ; il ne voit ni le budget, '
    'ni les dépenses générales du chantier, ni les montants des achats. Son compte est conservé.',
    '<b>Équipe de chantier</b> : rapports en lecture et signalements ; aucun montant visible.',
    '<b>Concepteurs</b> : aucun accès aux données des entreprises clientes, sauf un <b>accès support</b> demandé avec motif, '
    'accordé par le DG, limité de 1 à 72 h, retirable et journalisé. Double authentification obligatoire.',
    '<b>Messagerie</b> : seuls les participants d\'une conversation lisent ses messages ; modification par l\'auteur pendant '
    '15 min, suppression pour tous pendant 48 h, 3 messages épinglés au plus ; 5 appareils par compte au plus.',
    '<b>Assistant IA</b> : il lit les données avec la session de la personne (jamais plus qu\'elle ne voit), ne peut rien modifier, '
    'et suit la fiche des droits du rôle.',
    '<b>Compte désactivé</b> : connexion refusée, clés de messagerie retirées, données effacées du téléphone.'])
histoire.append(Spacer(1, 4))
histoire.append(P('Seuils de validation des achats', h2))
histoire.append(tableau([['Rôle', 'Montant maximum validé seul']] +
                        [[dict((c, l) for c, l, _ in ROLES).get(r, r),
                          'Sans limite' if v == 'Infinity' else f"{int(v.replace('_', '')):,} FCFA".replace(',', ' ')]
                         for r, v in SEUILS.items()], [70 * mm, 100 * mm]))
histoire.append(PageBreak())

# ---------- 5. Fonctionnalités ----------
histoire += [P('5. Fonctionnalités par module', h1),
             tableau([['Module', 'Fonctionnalités principales'],
                      ['Accueil / tableau de bord', 'Bandeau de l\'entreprise, alertes défilantes (dépassement de budget, stock bas, demandes en attente), indicateurs par chantier, export Excel'],
                      ['Chantiers', 'Fiche chantier, budget par ligne (import Excel), dépenses, avancement, étapes planifiées, équipes affectées, marges (direction)'],
                      ['Achats et stocks', 'Demandes d\'achat, validation par seuil, commandes, réception avec écart, stock calculé, catalogue des articles, alertes de stock bas'],
                      ['Rapports journaliers', 'Météo, effectif, travaux, photos (visionneuse), auteur et poste, impression PDF'],
                      ['Signalements', 'Création par l\'équipe, traitement QHSE, suivi jusqu\'à la clôture'],
                      ['Ventes', 'Clients, produits, tarifs, devis → commande → bon de livraison → facture → encaissement, TVA, stock des produits finis, chiffre d\'affaires'],
                      ['Documents', 'Gestionnaire de fichiers de l\'entreprise : dossiers, dépôt, aperçu, droits de dépôt et de suppression'],
                      ['Messagerie', 'Conversations directes et de groupe, pièces jointes, chiffrement de bout en bout, ✓ / ✓✓ / lu, réponses citées, réactions, '
                       'transfert, modification, suppression pour moi / pour tous, épinglage, messages importants, recherche, informations de lecture, code de sécurité'],
                      ['Appels', 'Appels vocaux de téléphone à téléphone (WebRTC chiffré), relais Cloudflare TURN si besoin'],
                      ['Assistant IA', 'Réponses sur l\'utilisation de l\'application et résumé chiffré des données visibles ; gratuit (Cloudflare Workers AI)'],
                      ['Comptes', 'Création des comptes par la direction, rôles, affectation, mot de passe temporaire, activation / désactivation'],
                      ['Mon compte', 'Changer de mot de passe, double authentification, PIN, empreinte / visage'],
                      ['Historique', 'Journal d\'audit : qui a fait quoi, quand, avec ancienne et nouvelle valeur'],
                      ['Plateforme (concepteurs)', 'Créer et relier les entreprises clientes, accès support encadré, console de maintenance'],
                      ['Hors ligne', 'Toute l\'application s\'ouvre et enregistre sans réseau ; synchronisation automatique']],
                     [38 * mm, 132 * mm]),
             PageBreak()]

# ---------- 6. Sécurité en place ----------
histoire += [P('6. Sécurité : mesures en place', h1),
             tableau([['Domaine', 'Mesure'],
                      ['Accès au serveur', 'Règles RLS PostgreSQL sur chaque table ; écritures métier par fonctions qui vérifient droits, chantier, montant et version'],
                      ['Comptes', 'Pas d\'inscription libre ; mot de passe ≥ 10 caractères avec majuscule, chiffre, symbole ; mot de passe temporaire à changer ; '
                       '5 échecs = blocage ; 20 essais par adresse IP'],
                      ['Double authentification', 'Code à 6 chiffres (TOTP) : obligatoire pour concepteurs et maintenance, au choix pour les autres ; exigée par le serveur une fois activée'],
                      ['Anti-robot', 'Cloudflare Turnstile vérifié par le serveur (code entreprise, connexion, page d\'accueil)'],
                      ['Appareil', 'Copie hors ligne chiffrée AES-256-GCM (clé non exportable), effacée à la déconnexion ; inutilisable après 72 h sans serveur ; '
                       'verrouillage après 30 min'],
                      ['Messagerie', 'Chiffrement de bout en bout ECDH P-256 + HKDF-SHA256 + AES-256-GCM, clé par message et par appareil, '
                       'pièces jointes chiffrées, code de sécurité ; stockage privé, liens temporaires (1 h), 10 Mo max'],
                      ['Appels', 'Voix chiffrée de bout en bout (DTLS-SRTP de WebRTC) ; le relais ne peut pas écouter'],
                      ['Application web', 'Politique CSP stricte (aucun script injecté, pas d\'eval), textes échappés, en-têtes anti-clickjacking et HSTS prêts'],
                      ['Traçabilité', 'Journal d\'audit non modifiable, journal de sécurité des concepteurs, alerte nouvel appareil'],
                      ['Sauvegardes', 'Sauvegarde chiffrée chaque nuit vers Cloudflare R2 (Europe), copies non effaçables 30 jours'],
                      ['Secrets', 'Aucune clé secrète dans l\'application : elles restent dans les fonctions serveur ; contrôles automatiques GitHub']],
                     [35 * mm, 135 * mm]),
             PageBreak()]

# ---------- 7. Comparaison ----------
histoire += [P('7. Comparaison de sécurité avec des applications connues', h1),
             P('Comparaison établie à partir des informations <b>publiques</b> des éditeurs, à la date du dossier. Elle sert à situer '
               'Build Tracking Pro, pas à certifier les autres produits : à revérifier avant toute communication externe.', petit)]
O, N, Pt = '<font color="#2b8a3e"><b>Oui</b></font>', '<font color="#c92a2a"><b>Non</b></font>', '<font color="#e8590c"><b>Partiel</b></font>'
comp = [['Critère', 'Build Tracking Pro ' + version, 'WhatsApp', 'Signal', 'Microsoft Teams', 'Logiciel BTP SaaS type*'],
        ['Messages chiffrés de bout en bout', O + ' (si tous les participants ont une clé)', O + ' (par défaut)', O + ' (par défaut)', Pt + ' (appels 1-à-1 en option ; messages chiffrés côté serveur)', N + ' (chiffrés en transit et au repos)'],
        ['Confidentialité persistante (« forward secrecy »)', N + ' (clé de message aléatoire, mais clé d\'appareil fixe)', O + ' (protocole Signal, double ratchet)', O + ' (double ratchet)', N, N],
        ['Vérification de l\'interlocuteur', O + ' code de sécurité 60 chiffres', O + ' code / QR', O + ' numéro de sécurité', N, N],
        ['Pièces jointes chiffrées de bout en bout', O, O, O, N, N],
        ['Appels chiffrés de bout en bout', O + ' (WebRTC)', O, O, Pt, 'Sans objet'],
        ['Double authentification', O + ' (obligatoire concepteurs)', O + ' (PIN en 2 étapes)', O + ' (PIN / verrou)', O + ' (Entra ID)', O + ' (souvent via SSO)'],
        ['Contrôle d\'accès par rôle et par chantier', O + ' (RLS serveur)', 'Sans objet', 'Sans objet', Pt + ' (équipes, canaux)', O],
        ['Journal d\'audit non modifiable', O, N, N, O + ' (offres entreprise)', O],
        ['Fonctionnement complet hors ligne', O + ' (saisie + synchro)', Pt + ' (file d\'envoi)', Pt + ' (file d\'envoi)', Pt, Pt + ' (selon le produit)'],
        ['Données locales chiffrées par l\'application', O + ' (AES-256-GCM)', Pt + ' (chiffrement du téléphone)', O + ' (base chiffrée)', Pt, Pt],
        ['Messages éphémères', N, O, O, N, N],
        ['Code source public et audité', Pt + ' (dépôt ; pas d\'audit externe)', N, O + ' (audits publics)', N, N],
        ['Certifications (ISO 27001, SOC 2)', N + ' (hébergeur Supabase : SOC 2)', O + ' (Meta)', 'Non publié', O, O + ' (souvent)'],
        ['Test d\'intrusion externe', N + ' (prévu)', O, O, O, O + ' (souvent)'],
        ['Hébergement des données', 'Union européenne (Paris)', 'Monde (Meta)', 'États-Unis', 'Selon la région du client', 'Souvent États-Unis / UE']]
histoire.append(tableau(comp, [36 * mm, 32 * mm, 24 * mm, 24 * mm, 28 * mm, 26 * mm]))
histoire.append(P('* « Logiciel BTP SaaS type » : profil courant des plateformes de gestion de chantier vendues en abonnement '
                  '(chiffrement en transit et au repos, SSO, rôles, journal), sans viser un produit précis.', petit))
histoire += [P('Ce qu\'il faut retenir', h2)] + puces([
    '<b>Points forts</b> : pour une application de gestion de chantier, le niveau est <b>supérieur</b> à la moyenne : chiffrement de bout en '
    'bout de la messagerie et des pièces jointes (ce que la plupart des logiciels métier et Teams ne font pas pour les messages), contrôle '
    'd\'accès fin par rôle et par chantier vérifié par le serveur, journal d\'audit, copie hors ligne chiffrée, données en Europe.',
    '<b>Écart avec WhatsApp et Signal</b> : pas de <b>double ratchet</b> (si la clé d\'un appareil était volée, les anciens messages de cet '
    'appareil pourraient être lus), pas de messages éphémères, pas de « sealed sender » (le serveur sait qui écrit à qui).',
    '<b>Écart avec les logiciels du marché</b> : pas encore de test d\'intrusion externe ni de certification ; offre Supabase gratuite '
    '(durée de session non limitable, pas de sauvegarde quotidienne du fournisseur — compensé par la sauvegarde R2 de nuit).',
    '<b>Priorités recommandées</b> : 1) test d\'intrusion externe ; 2) offre Supabase Pro avant les vraies données ; 3) dépôt privé + Cloudflare '
    'Pages avec en-têtes ; 4) contrôle du vrai type des fichiers et antivirus ; 5) à terme, protocole à double ratchet (bibliothèque libsignal).'])
histoire.append(PageBreak())

# ---------- 8. Tests ----------
histoire += [P('8. Actions de test', h1),
             P('8.1 Tests automatiques (navigateur Chromium piloté par Playwright)', h2),
             P('Les tests « local » tournent sans serveur avec l\'entreprise fictive DEMO ; les tests « serveur » utilisent le serveur de '
               '<b>démonstration</b> (jamais la production). Commande : <font name="Mono">node tests/&lt;nom&gt;.test.js</font>.', corps),
             tableau([['Test', 'Ce qui est vérifié']] + [[a, b] for a, b in [
                 ('local-fonctionnel', 'Parcours complet de chaque rôle : chantiers, budget, achats, stock, rapports, signalements, exports, droits (178 vérifications)'),
                 ('local-v015', 'Visionneuse photos, poste de l\'auteur, magasinier sans budget ni montants'),
                 ('local-deverrouillage', 'PIN, empreinte / visage (capteur virtuel), verrouillage, limites d\'essais'),
                 ('local-assistant-droits', 'Les droits de l\'assistant IA sont identiques à ceux de l\'application ; options selon le rôle'),
                 ('local-ventes', 'Circuit devis → commande → livraison → facture → encaissement ; magasin et production sans prix'),
                 ('local-messagerie', 'Conversations, groupes, pièces jointes, non lus'),
                 ('local-messagerie-whatsapp', 'Réponses, réactions, modification 15 min, suppression pour tous 48 h, épinglage, important, transfert, recherche (44 vérifications)'),
                 ('mise-a-jour', 'Un téléphone resté sur une ancienne version reçoit la nouvelle sans erreur'),
                 ('serveur-securite', 'Corrections de l\'audit : blocages, mot de passe temporaire, double authentification, refus du serveur'),
                 ('serveur-modules-metier', 'Règles métier appliquées par le serveur (droits, chantier, seuils, versions)'),
                 ('serveur-affectation', 'Affectation à un chantier reçue en temps réel'),
                 ('serveur-deverrouillage-code', 'Déverrouillage par code de l\'application d\'authentification'),
                 ('serveur-documents', 'Gestionnaire de fichiers : droits de dépôt, lecture, suppression'),
                 ('serveur-ventes', 'Ventes : règles imposées par le serveur, appel direct à l\'API refusé'),
                 ('serveur-messagerie-concepteurs', 'Messagerie entre concepteurs et entreprises, cloisonnement'),
                 ('serveur-messagerie-whatsapp', 'Chiffrement de bout en bout réel entre deux comptes, serveur ne voit que du chiffré, fichier déchiffré, '
                  'nouvel appareil, accusés ✓✓, refus des fraudes (31 vérifications)'),
                 ('serveur-appels', 'Appel vocal entre deux comptes, relais, diagnostic')]],
                     [45 * mm, 125 * mm]),
             P('8.2 Actions de test manuelles par rôle (sur le terrain, entreprise DEMO)', h2)]
manuels = [
    ('Chef de chantier', ['Faire le rapport du jour avec 2 photos en moins de 2 minutes', 'Sortir 20 sacs de ciment', 'Demande d\'achat urgente de fer HA 12',
                          'Refaire en mode avion puis réactiver le réseau : le badge passe à « Synchronisé »']),
    ('Magasinier', ['Réceptionner une commande avec une quantité différente : l\'écart s\'affiche, le stock augmente',
                    'Vérifier qu\'aucun budget, dépense générale ni montant d\'achat n\'est visible']),
    ('Conducteur de travaux', ['Constater qu\'une demande > 500 000 FCFA remonte au niveau supérieur', 'Importer un budget depuis le modèle Excel', 'Mettre à jour l\'avancement']),
    ('Direction (DG)', ['Lire le tableau de bord : quel chantier dérape et pourquoi', 'Valider ou refuser une demande d\'achat', 'Exporter vers Excel',
                        'Changer l\'affectation d\'un compte : le téléphone de la personne se met à jour en direct']),
    ('Comptable / DAF', ['Saisir une dépense, voir les marges', 'Encaisser une facture de vente', 'Consulter l\'historique (journal d\'audit)']),
    ('Commercial', ['Faire un devis, le transformer en commande puis en facture', 'Vérifier qu\'aucune donnée de chantier sensible n\'est visible']),
    ('Messagerie (2 téléphones)', ['Envoyer un message et une photo : cadenas affiché, ✓ puis ✓✓ puis ✓✓ bleu', 'Comparer le code de sécurité sur les deux téléphones',
                                   'Répondre, réagir, modifier (moins de 15 min), supprimer pour tous, épingler', 'Ouvrir sur un nouvel appareil : les anciens messages chiffrés restent illisibles (normal)']),
    ('Sécurité (testeur)', ['5 mauvais mots de passe : compte bloqué 5 minutes', 'Activer la double authentification puis se reconnecter',
                            'Désactiver un compte : la personne est déconnectée et ses données effacées du téléphone',
                            'Tenter d\'ouvrir une adresse d\'écran interdite au rôle : accès refusé']),
]
lignes = [['Rôle', 'Actions à faire', 'Résultat']]
for r, acts in manuels:
    lignes.append([f'<b>{r}</b>', '<br/>'.join('☐ ' + a for a in acts), 'OK ☐  /  Problème ☐<br/>Remarques :'])
histoire.append(tableau(lignes, [32 * mm, 103 * mm, 35 * mm]))
histoire.append(P('Avant chaque séance : compte de maintenance → « Maintenance » → « Réinitialiser les données de démo ». '
                  'Les identifiants des testeurs sont remis séparément (dossier privé, jamais publié).', petit))
histoire.append(PageBreak())

# ---------- 9. Limites ----------
histoire += [P('9. Limites connues et prochaines étapes', h1)]
histoire += puces([
    'Un téléphone <b>déverrouillé</b>, application ouverte, montre ce que le compte voit : verrouillage du téléphone et déconnexion automatique indispensables.',
    'Messagerie : pas de double ratchet ; un nouvel appareil ne lit pas l\'historique chiffré ; message en clair (signalé) si un participant n\'a pas de clé.',
    'Sans l\'offre Supabase Pro, une session volée reste valable jusqu\'à la déconnexion.',
    'Le vrai type des fichiers reçus et l\'antivirus ne sont pas encore contrôlés (types limités à des formats sûrs, aucun fichier exécuté).',
    'À faire hors code : test d\'intrusion, avis juridique (loi n° 2024/017), offre Supabase Pro, dépôt privé + Cloudflare Pages, '
    'double authentification sur les comptes techniques, charte de sécurité signée par l\'équipe.'])
histoire.append(Spacer(1, 6))
histoire.append(encadre('Documents liés dans le dépôt : docs/ARCHITECTURE.md, docs/MODELE_DONNEES.md, docs/SECURITE.md, '
                        'docs/GUIDE_TEST_TERRAIN.md, docs/PLAN_INCIDENT.md, docs/CHARTE_SECURITE.md, tests/README.md.', fond=BLEU_FOND, bord=ENCRE))

# ---------- Mise en page ----------
def pied(c, doc):
    c.saveState()
    w, h = doc.pagesize
    c.setStrokeColor(ACCENT); c.setLineWidth(2); c.line(15 * mm, h - 12 * mm, w - 15 * mm, h - 12 * mm)
    c.setFont('Sans', 7.5); c.setFillColor(DOUX)
    c.drawString(15 * mm, 9 * mm, f'Build Tracking Pro {version} — Dossier technique — {aujourd} — Données fictives')
    c.drawRightString(w - 15 * mm, 9 * mm, f'Page {doc.page}')
    c.restoreState()

sortie = 'docs/Dossier_technique_Build_Tracking_Pro.pdf'
doc = BaseDocTemplate(sortie, pagesize=A4, title='Build Tracking Pro — Dossier technique', author='Build Tracking Pro',
                      leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=16 * mm)
fp = Frame(20 * mm, 16 * mm, A4[0] - 40 * mm, A4[1] - 34 * mm, id='p')
L = landscape(A4)
fl = Frame(13 * mm, 14 * mm, L[0] - 26 * mm, L[1] - 30 * mm, id='l')
doc.addPageTemplates([PageTemplate('portrait', [fp], onPage=pied, pagesize=A4),
                      PageTemplate('paysage', [fl], onPage=pied, pagesize=L)])
doc.build(histoire)
print('Écrit :', sortie, '—', len(ROLES), 'rôles,', len(DROITS), 'droits')
