"""
scripts/generer-pdf-identifiants.py — Fabrique le PDF des identifiants de démonstration.

Utilisation (depuis la racine du projet, Python 3 + reportlab) :
    pip install reportlab
    node scripts/generer-comptes-demo.mjs        # (seulement pour changer les mots de passe)
    python3 scripts/generer-pdf-identifiants.py

Lit prive/identifiants-demo.json et écrit prive/Identifiants_comptes_demo_Build_Tracking_Pro.pdf.
Le dossier prive/ n'est JAMAIS publié (voir .gitignore).
Police : DejaVu Sans (installée sur la plupart des Linux ; sinon adapter le chemin D ci-dessous).
"""
import json, datetime, re
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

D = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Sans', D + 'DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('Sans-B', D + 'DejaVuSans-Bold.ttf'))
pdfmetrics.registerFont(TTFont('Mono', D + 'DejaVuSansMono.ttf'))
pdfmetrics.registerFont(TTFont('Mono-B', D + 'DejaVuSansMono-Bold.ttf'))
from reportlab.lib.fonts import addMapping
addMapping('Sans', 0, 0, 'Sans'); addMapping('Sans', 1, 0, 'Sans-B')

ENCRE = colors.HexColor('#0f1b2d'); ACCENT = colors.HexColor('#e8590c'); DOUX = colors.HexColor('#5b6574')
FILET = colors.HexColor('#d9dde3'); FOND = colors.HexColor('#f4f5f7'); ALERTE = colors.HexColor('#fff2d9')

donnees = json.load(open('prive/identifiants-demo.json'))
comptes = donnees['comptes']
VERSION = re.search(r"VERSION_APP = '([^']+)'", open('js/version.js').read()).group(1)
ADRESSE = 'https://build-tracking-pro.pages.dev'

S = lambda name, **k: ParagraphStyle(name, fontName=k.pop('font', 'Sans'), fontSize=k.pop('size', 9.5), leading=k.pop('leading', 13), textColor=k.pop('color', ENCRE), **k)
titre = S('t', font='Sans-B', size=20, leading=24)
sous = S('s', size=10.5, color=DOUX, leading=14)
h2 = S('h2', font='Sans-B', size=12, leading=15, spaceBefore=8, spaceAfter=5)
corps = S('c')
petit = S('p', size=8.3, leading=11, color=DOUX)
cell = S('cell', size=8, leading=10)
cellB = S('cellB', font='Sans-B', size=8, leading=10)
mono = S('mono', font='Mono-B', size=8.6, leading=11, splitLongWords=0)
entete_cell = S('eh', font='Sans-B', size=8, leading=10, color=colors.white)

ACCES = {
  'dg': 'Tout : tableau de bord, marges, validation de tous les achats, création de chantiers, gestion des comptes',
  'daf': 'Tableau de bord, marges, dépenses, validation de tous les achats, historique, exports',
  'comptable': 'Tableau de bord, marges, saisie et export des dépenses, historique',
  'secretaire': 'Tous les chantiers (lecture), saisie des factures reçues, exports',
  'directeur_technique': 'Tous les chantiers, budgets, création de chantiers, équipes, achats jusqu\'à 5 M FCFA',
  'directeur_travaux': 'Tous les chantiers, budgets, équipes, rapports, achats jusqu\'à 2 M FCFA',
  'conducteur': 'Ses chantiers : budget, dépenses, rapports, achats jusqu\'à 500 000 FCFA',
  'chef_chantier': 'Son chantier : rapport du jour, dépenses, demandes d\'achat, stock, réceptions, signalements',
  'qhse': 'Tous les chantiers : rapports (volet sécurité), traitement des signalements',
  'responsable_achats': 'Tous les chantiers : commandes fournisseurs, réceptions, catalogue des articles',
  'magasinier': 'Ses chantiers : stock (entrées, sorties), réceptions, livraisons. Aucun montant visible',
  'responsable_materiel': 'Ses chantiers : demandes d\'achat, sorties de stock (carburant...), dépenses matériel',
  'commercial': 'Ventes : clients, devis, commandes, factures, tarifs, bons de livraison',
  'responsable_production': 'Produits finis : catalogue, production, stock, livraisons. Aucun prix visible',
  'equipe': 'Son chantier : consultation des rapports et envoi de signalements. Aucun montant visible',
}
POLES = [
  ('Direction et administration', ['dg', 'daf', 'comptable', 'secretaire']),
  ('Production', ['directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse']),
  ('Logistique', ['responsable_achats', 'magasinier', 'responsable_materiel']),
  ('Ventes et préfabrication', ['commercial', 'responsable_production']),
  ('Équipes de chantier', ['equipe']),
]

def pied(c, doc):
    c.saveState()
    c.setFillColor(ACCENT); c.rect(0, A4[1] - 6, A4[0], 6, stroke=0, fill=1)
    c.setFont('Sans', 7.5); c.setFillColor(DOUX)
    c.drawString(18 * mm, 10 * mm, 'Build Tracking Pro · Identifiants de démonstration · CONFIDENTIEL : ne pas publier ni envoyer par WhatsApp')
    c.drawRightString(A4[0] - 18 * mm, 10 * mm, f'Page {doc.page}')
    c.restoreState()

def tableau(lignes):
    data = [[Paragraph(t, entete_cell) for t in ['Nom (fictif)', 'Fonction', 'Identifiant', 'Mot de passe', 'Ce que le compte permet']]]
    for c in lignes:
        data.append([Paragraph(c['nom'], cellB), Paragraph(c['fonction'], cell), Paragraph(c['identifiant'], mono),
                     Paragraph(c['motDePasse'].replace('&', '&amp;').replace('<', '&lt;'), mono), Paragraph(ACCES[c['role']], cell)])
    t = Table(data, colWidths=[27 * mm, 28 * mm, 35 * mm, 37 * mm, 47 * mm], repeatRows=1)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), ENCRE), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, FOND]),
        ('LINEBELOW', (0, 0), (-1, -1), 0.4, FILET), ('BOX', (0, 0), (-1, -1), 0.6, FILET),
        ('TOPPADDING', (0, 0), (-1, -1), 3.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 3.5),
        ('LEFTPADDING', (0, 0), (-1, -1), 5), ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    return t

def encadre(paragraphes, fond=ALERTE, bord=colors.HexColor('#f0a51a')):
    t = Table([[paragraphes]], colWidths=[174 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), fond), ('LINEBEFORE', (0, 0), (0, -1), 3, bord),
                           ('LEFTPADDING', (0, 0), (-1, -1), 10), ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return t

date = datetime.date.today().strftime('%d/%m/%Y')
histoire = [
  Paragraph('Build Tracking Pro', titre),
  Paragraph(f'Identifiants des comptes de démonstration · version {VERSION} · {date}', sous),
  Spacer(1, 10),
  encadre([
    Paragraph('<b>Document confidentiel.</b> Toutes les personnes et les données de la démonstration sont <b>fictives</b>. '
              'Remettez à chaque testeur uniquement sa propre ligne, en main propre. Ne publiez pas ce document '
              '(dépôt GitHub, groupe WhatsApp, e-mail collectif).', corps),
  ]),
  Spacer(1, 10),
  Paragraph('Se connecter', h2),
  encadre([Paragraph('Code entreprise : <font face="Mono-B" size="13">DEMO</font> '
                     '<font size="8.5" color="#5b6574">(demandé une seule fois par appareil, puis mémorisé automatiquement)</font>', corps)],
          fond=colors.HexColor('#e7f0fc'), bord=colors.HexColor('#1d5fb4')),
  Spacer(1, 6),
  Paragraph(f'1. Ouvrez l\'application à sa <b>nouvelle adresse</b> : <b>{ADRESSE}</b>', corps),
  Paragraph('2. Saisissez le <b>code entreprise DEMO</b> (première fois seulement), puis l\'<b>identifiant</b> et le <b>mot de passe</b> exactement comme écrits ci-dessous '
            '(une majuscule au début, des tirets, deux chiffres à la fin).', corps),
  Paragraph('3. Après 5 erreurs, le compte est bloqué 5 minutes. Sans activité pendant 30 minutes, la session se ferme.', corps),
  Paragraph('4. Chacun peut changer son mot de passe dans « Mon compte » : le mot de passe de ce document ne marche alors plus. '
            'Pour une démonstration partagée, gardez les mots de passe d\'origine.', corps),
  *([Paragraph('5. <b>Mot de passe oublié ?</b> Touchez ce lien sous le mot de passe : le <b>code de secours</b> est à la dernière page.', corps)] if donnees.get('codeSecours') else []),
]
for pole, roles in POLES:
    lignes = [c for c in comptes if c['role'] in roles]
    lignes.sort(key=lambda c: (roles.index(c['role']), c['nom']))
    histoire += [Paragraph(f'{pole} ({len(lignes)} compte{"s" if len(lignes) > 1 else ""})', h2), tableau(lignes)]

dev = next(c for c in comptes if c['role'] == 'developpeur')
histoire += [
  PageBreak(),
  Paragraph('Compte privé de maintenance', titre),
  Paragraph('Réservé aux développeurs chargés de la maintenance et des mises à jour. Page à détacher et à conserver séparément.', sous),
  Spacer(1, 12),
]
t = Table([[Paragraph('Code entreprise', cellB), Paragraph('DEMO', S('m1', font='Mono-B', size=10, leading=13))],
           [Paragraph('Identifiant', cellB), Paragraph(dev['identifiant'], S('m2', font='Mono-B', size=13, leading=16))],
           [Paragraph('Mot de passe', cellB), Paragraph(dev['motDePasse'].replace('&', '&amp;').replace('<', '&lt;'), S('m3', font='Mono-B', size=13, leading=16))],
           [Paragraph('Nom affiché', cellB), Paragraph(dev['nom'], cell)]], colWidths=[40 * mm, 134 * mm])
t.setStyle(TableStyle([('BOX', (0, 0), (-1, -1), 1, ENCRE), ('LINEBELOW', (0, 0), (-1, -2), 0.4, FILET),
                       ('BACKGROUND', (0, 0), (0, -1), FOND), ('TOPPADDING', (0, 0), (-1, -1), 9), ('BOTTOMPADDING', (0, 0), (-1, -1), 9), ('LEFTPADDING', (0, 0), (-1, -1), 10)]))
histoire += [t, Spacer(1, 8), Paragraph('<b>Double authentification obligatoire</b> : à la première connexion, un QR code s\'affiche. Scannez-le avec Google Authenticator, '
                                       'Microsoft Authenticator ou 2FAS, puis saisissez le code à 6 chiffres. Un code est ensuite demandé à chaque connexion.', corps),
             Spacer(1, 6), Paragraph('Ce que permet ce compte', h2)]
for txt in [
  '<b>Maintenance</b> : version installée, état du réseau et du stockage du téléphone, file de synchronisation, erreurs techniques capturées.',
  '<b>Analyse d\'utilisation</b> : saisies par module et par personne sur 30 jours, utilisateurs actifs, connexions réussies et échouées.',
  '<b>Profil de l\'entreprise</b> : raison sociale, sigle, slogan, coordonnées, NIU, RCCM, <b>logo</b> et <b>couleur</b> de l\'interface.',
  '<b>Comptes utilisateurs</b> : création, modification, désactivation, déblocage et réinitialisation des mots de passe (avec le Directeur général, qui ne voit pas ce compte).',
  '<b>Sauvegarde et restauration</b> complètes, vidage du cache, réinitialisation des données de démonstration.',
  'Par principe du moindre privilège, ce compte <b>ne voit pas</b> les chiffres de l\'entreprise (budgets, marges, dépenses).',
]:
    histoire.append(Paragraph('• ' + txt, S('li', leftIndent=10, spaceAfter=4)))
histoire += [Spacer(1, 12), encadre([
  Paragraph('<b>Recommandations de sécurité</b>', corps),
  Paragraph('Changez ce mot de passe dès la première connexion (« Mon compte » → « Changer mon mot de passe ») et rangez-le dans un gestionnaire '
            'de mots de passe (ex. Bitwarden). Ne le partagez jamais par message. '
            'Créer une entreprise cliente est réservé à l\'espace concepteurs (document séparé).', corps),
])]
# Code de secours (« Mot de passe oublié ? », provisoire) : seul sur la dernière page, à garder par le responsable
if donnees.get('codeSecours'):
    histoire += [
      PageBreak(),
      Paragraph('Code de secours', titre),
      Paragraph('À garder pour vous. Ne remettez pas cette page aux testeurs.', sous),
      Spacer(1, 12),
      encadre([Paragraph('Code de secours : <font face="Mono-B" size="17">' + donnees['codeSecours'] + '</font>', S('cs', leading=24))],
              fond=colors.HexColor('#e7f0fc'), bord=colors.HexColor('#1d5fb4')),
      Spacer(1, 10), Paragraph('Changer un mot de passe oublié', h2)]
    for txt in [
      '1. Ouvrez l\'entreprise <b>DEMO</b>, puis touchez <b>« Mot de passe oublié ? »</b> sous le champ du mot de passe.',
      '2. Saisissez l\'identifiant (ex. <b>dg</b>), le code de secours, puis deux fois le nouveau mot de passe.',
      '3. Validez : l\'application se connecte directement. L\'ancien mot de passe ne marche plus et les autres appareils de ce compte sont déconnectés.',
    ]:
        histoire.append(Paragraph(txt, S('li2', spaceAfter=4)))
    histoire += [Spacer(1, 10), encadre([
      Paragraph('<b>Ce code ouvre tous les comptes de la démonstration</b>, y compris celui du directeur général. '
                'Après 5 codes faux, attendez 15 minutes. Il ne marche pas pour les vraies entreprises, et cette possibilité sera retirée au lancement.', corps)])]
sortie = 'prive/Identifiants_comptes_demo_Build_Tracking_Pro.pdf'
doc = SimpleDocTemplate(sortie, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=18 * mm,
                        title='Build Tracking Pro — Identifiants de démonstration', author='Build Tracking Pro')
doc.build(histoire, onFirstPage=pied, onLaterPages=pied)
print(sortie)
