"""
scripts/generer-pdf-concepteurs.py — PDF privé des accès à l'ESPACE CONCEPTEURS.

Lit prive/acces-concepteurs.json (jamais publié) et écrit prive/Acces_concepteurs_Build_Tracking_Pro.pdf.
Utilisation : pip install reportlab ; python3 scripts/generer-pdf-concepteurs.py
"""
import json, datetime
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

D = '/usr/share/fonts/truetype/dejavu/'
for nom, f in [('Sans', 'DejaVuSans.ttf'), ('Sans-B', 'DejaVuSans-Bold.ttf'), ('Mono-B', 'DejaVuSansMono-Bold.ttf')]:
    pdfmetrics.registerFont(TTFont(nom, D + f))
ENCRE, VIOLET, DOUX, FOND = colors.HexColor('#0f1b2d'), colors.HexColor('#5f3dc4'), colors.HexColor('#5b6574'), colors.HexColor('#f4f1ff')
d = json.load(open('prive/acces-concepteurs.json'))
S = lambda n, **k: ParagraphStyle(n, fontName=k.pop('font', 'Sans'), fontSize=k.pop('size', 10), leading=k.pop('leading', 14), textColor=k.pop('color', ENCRE), **k)
titre, sous, h2, corps, mono = S('t', font='Sans-B', size=20, leading=24), S('s', size=10.5, color=DOUX), S('h', font='Sans-B', size=12.5, leading=16, spaceBefore=12, spaceAfter=6, keepWithNext=1), S('c'), S('m', font='Mono-B', size=12, leading=15)
echap = lambda x: x.replace('&', '&amp;').replace('<', '&lt;')

def pied(c, doc):
    c.saveState(); c.setFillColor(VIOLET); c.rect(0, A4[1] - 6, A4[0], 6, stroke=0, fill=1)
    c.setFont('Sans', 7.5); c.setFillColor(DOUX)
    c.drawString(18 * mm, 10 * mm, 'Build Tracking Pro · Accès concepteurs · STRICTEMENT CONFIDENTIEL')
    c.restoreState()

def boite(contenu, fond=FOND):
    t = Table([[contenu]], colWidths=[174 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), fond), ('LINEBEFORE', (0, 0), (0, -1), 3, VIOLET),
                           ('LEFTPADDING', (0, 0), (-1, -1), 10), ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return t

h = [Paragraph('Espace concepteurs', titre),
     Paragraph(f'Build Tracking Pro · accès réservés aux concepteurs · {datetime.date.today():%d/%m/%Y}', sous), Spacer(1, 12),
     boite([Paragraph('<b>Strictement confidentiel.</b> Ces accès permettent de créer, relier, suspendre les entreprises clientes '
                      'et de réinitialiser l\'accès de leurs Directeurs généraux. Remettez à chaque concepteur uniquement sa ligne. '
                      'Changez votre mot de passe dès la première connexion.', corps)]),
     Paragraph('Adresse de l\'application', h2),
     Paragraph('<b>https://build-tracking-pro.pages.dev</b> (nouvelle adresse)', corps),
     Paragraph('Code spécial des concepteurs', h2),
     Table([[Paragraph(d['code'], S('code', font='Mono-B', size=22, leading=26, color=VIOLET))]], colWidths=[174 * mm],
           style=[('BOX', (0, 0), (-1, -1), 1.5, VIOLET), ('TOPPADDING', (0, 0), (-1, -1), 12), ('BOTTOMPADDING', (0, 0), (-1, -1), 12), ('LEFTPADDING', (0, 0), (-1, -1), 14)]),
     Paragraph('À saisir sur l\'écran « Code entreprise » à la place du code d\'une entreprise. Il ne suffit pas : '
               'il faut aussi un compte concepteur et son mot de passe.', S('a', size=9, color=DOUX)),
     Paragraph('Comptes concepteurs', h2)]
lignes = [[Paragraph(x, S('e', font='Sans-B', size=9, color=colors.white)) for x in ['Concepteur', 'Identifiant', 'Mot de passe']]]
for c in d['comptes']:
    lignes.append([Paragraph(c['nom'], S('n', font='Sans-B')), Paragraph(c['identifiant'], mono), Paragraph(echap(c['motDePasse']), mono)])
t = Table(lignes, colWidths=[50 * mm, 50 * mm, 74 * mm])
t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), ENCRE), ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, FOND]),
                       ('BOX', (0, 0), (-1, -1), .6, colors.HexColor('#d9dde3')), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                       ('TOPPADDING', (0, 0), (-1, -1), 7), ('BOTTOMPADDING', (0, 0), (-1, -1), 7), ('LEFTPADDING', (0, 0), (-1, -1), 8)]))
h += [t, Spacer(1, 5), Paragraph('Mots de passe remis à la création des comptes. Si un concepteur a changé le sien, seul le nouveau fonctionne : '
                              'il n\'est écrit nulle part. En cas d\'oubli, un autre concepteur peut réinitialiser son accès.', S('r', size=9, color=DOUX, leading=12)),
      Paragraph('Ce que permet l\'espace concepteurs', h2)]
for x in ['<b>Créer une entreprise cliente</b> (code, raison sociale, sigle, maison mère facultative). Le mot de passe temporaire de son Directeur général s\'affiche une seule fois.',
          '<b>Relier une filiale à sa maison mère</b>, ou retirer ce lien. Les DG, DAF et directeurs techniques du groupe partagent alors la discussion « Direction du groupe ».',
          '<b>Suspendre ou réactiver</b> une entreprise cliente.',
          '<b>Redonner un accès</b> au Directeur général d\'une entreprise (mot de passe temporaire).',
          '<b>Créer d\'autres comptes concepteurs</b> (menu « Comptes »), suivre l\'utilisation (comptes, messages, dernière activité).',
          'Aucune entreprise cliente, pas même DEMO, ne peut créer d\'entreprise : le serveur le refuse.']:
    h.append(Paragraph('• ' + x, S('li', leftIndent=10, spaceAfter=4)))
h += [Paragraph('Double authentification (obligatoire depuis la version 0.7)', h2),
      boite([Paragraph('Le mot de passe seul ne suffit plus : chaque connexion demande aussi un <b>code à 6 chiffres</b> '
                       'qui change toutes les 30 secondes, affiché par une application sur <b>votre</b> téléphone.', corps)])]
for x in ['<b>Avant la première connexion</b> : installez Google Authenticator, Microsoft Authenticator ou 2FAS (gratuits).',
          '<b>Première connexion</b> : après le mot de passe, un QR code s\'affiche. Dans l\'application : « Ajouter » → « Scanner un QR code », '
          'puis saisissez le code affiché. (Sans appareil photo : « Saisir la clé à la main ».)',
          '<b>Connexions suivantes</b> : code entreprise, identifiant, mot de passe, puis le code à 6 chiffres du moment.',
          'Connexion <b>en ligne uniquement</b> ; déconnexion automatique après <b>10 minutes</b> sans activité ; 5 codes faux = déconnexion.',
          '<b>Téléphone perdu ou changé</b> : demandez à un AUTRE concepteur (espace concepteurs → « Sécurité » → « Réinitialiser sa double '
          'authentification »), après qu\'il a vérifié votre identité par téléphone ou en personne. Vous scannerez un nouveau QR code.',
          'Le <b>journal de sécurité</b> (même écran) liste chaque connexion (appareil, adresse IP) et chaque action sensible : '
          'consultez-le régulièrement ; une connexion inconnue = changez votre mot de passe et prévenez les autres concepteurs.']:
    h.append(Paragraph('• ' + x, S('li2', leftIndent=10, spaceAfter=4)))
h += [Paragraph('Aider une entreprise cliente', h2),
      Paragraph('Un concepteur n\'a <b>aucun compte</b> dans les entreprises clientes et ne voit pas leurs données. Pour aider un employé '
                '(mot de passe oublié), il demande un <b>accès support</b> depuis l\'espace concepteurs, avec un motif : le Directeur général '
                'l\'accorde ou le refuse, et l\'accès expire tout seul.', corps)]
SimpleDocTemplate('prive/Acces_concepteurs_Build_Tracking_Pro.pdf', pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                  topMargin=16 * mm, bottomMargin=18 * mm, title='Build Tracking Pro — Accès concepteurs').build(h, onFirstPage=pied, onLaterPages=pied)
print('prive/Acces_concepteurs_Build_Tracking_Pro.pdf')
