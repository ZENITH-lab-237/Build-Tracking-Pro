"""
scripts/generer-pdf-audit.py — Fabrique le RAPPORT D'AUDIT DE SÉCURITÉ « 20 points » (version 0.20).

Utilisation (depuis la racine du projet, Python 3 + reportlab) :
    python3 scripts/generer-pdf-audit.py

Écrit docs/Audit_securite_20_points.pdf. Aucun secret, données fictives.
"""
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.fonts import addMapping

D = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Sans', D + 'DejaVuSans.ttf')); pdfmetrics.registerFont(TTFont('Sans-B', D + 'DejaVuSans-Bold.ttf'))
addMapping('Sans', 0, 0, 'Sans'); addMapping('Sans', 1, 0, 'Sans-B')
ENCRE = colors.HexColor('#0f1b2d'); ACCENT = colors.HexColor('#e8590c'); DOUX = colors.HexColor('#5b6574')
FILET = colors.HexColor('#d9dde3'); FOND = colors.HexColor('#f4f5f7')
VERT = colors.HexColor('#2b8a3e'); ORANGE = colors.HexColor('#d9480f'); GRIS = colors.HexColor('#868e96')
S = lambda n, **k: ParagraphStyle(n, fontName=k.pop('font', 'Sans'), fontSize=k.pop('size', 10), leading=k.pop('leading', 14), textColor=k.pop('color', ENCRE), **k)
T = S('t', font='Sans-B', size=22, leading=27); ST = S('st', size=11.5, color=DOUX, leading=15, spaceAfter=12)
H = S('h', font='Sans-B', size=13, leading=17, color=ACCENT, spaceBefore=12, spaceAfter=5, keepWithNext=1)
C = S('c', spaceAfter=6, alignment=4); PU = S('pu', leftIndent=12, spaceAfter=3, alignment=4)
CE = S('ce', size=8.4, leading=11); CH = S('ch', font='Sans-B', size=8.6, leading=11, color=colors.white)

# (numéro, mesure, état, explication)  état : ok / corrige / so
POINTS = [
    (1, 'Clés API dans .env', 'ok', "Aucune clé secrète dans l'application. Les clés serveur sont dans les secrets Supabase et GitHub. Un contrôle automatique bloque tout envoi qui contiendrait une clé secrète."),
    (2, '.env dans .gitignore', 'ok', "« .env », « .env.* » et le dossier « prive/ » sont ignorés. Nouveau contrôle automatique : aucun fichier .env ne peut être suivi par Git."),
    (3, 'Limite d\'essais à la connexion', 'ok', "Production : jeton anti-robot (Turnstile) exigé par le serveur — vérifié, une connexion sans jeton est refusée. Limites par adresse IP de Supabase. Code entreprise : 20 essais / 10 min. Appareil : blocage 5 min après 5 erreurs."),
    (4, 'RLS activée', 'ok', "Toutes les tables ont la sécurité par ligne. Vérifié : aucune table sans RLS. Chaque entreprise ne voit que ses données."),
    (5, 'Mots de passe hachés', 'ok', "bcrypt sur le serveur (Supabase), PBKDF2 (100 000 tours) sur l'appareil. Les mots de passe ne circulent jamais en clair et ne sont jamais stockés."),
    (6, 'Droits vérifiés côté serveur', 'ok', "Règles RLS et fonctions serveur qui refusent ce que le rôle ne permet pas (seuils de validation, prix cachés, chantiers). Testé par les tests « serveur »."),
    (7, 'Clé publique côté client', 'ok', "Seules les clés « publishable » (publiques) sont dans l'application. La clé « service_role » reste sur le serveur."),
    (8, 'HTTPS partout', 'ok', "GitHub Pages et Supabase redirigent vers HTTPS (vérifié : http → 301). Politique CSP « upgrade-insecure-requests ». HSTS prêt pour Cloudflare Pages."),
    (9, 'Sessions qui expirent', 'corrige', "TROUVÉ : les sessions du serveur n'expiraient jamais (18 sessions d'un mois encore valables en production). CORRIGÉ : fermeture après 7 jours, ou 72 h sans usage (tâche automatique toutes les 15 min). L'application redemande alors le mot de passe (bug trouvé et corrigé au passage)."),
    (10, 'Saisies validées', 'ok', "Formats et longueurs vérifiés par les fonctions serveur et la base. Textes échappés à l'affichage. CSP stricte (pas de script étranger)."),
    (11, 'Taille max des envois', 'ok', "Imposée par le stockage du serveur : 10 Mo (messagerie), 25 Mo (documents). Les photos sont réduites avant l'envoi."),
    (12, 'Type de fichier vérifié', 'corrige', "AVANT : seule l'extension était contrôlée. MAINTENANT : la « signature » du contenu doit correspondre (un programme renommé en .pdf, une page web déguisée en .txt sont refusés). Le stockage n'accepte que la liste de types autorisés."),
    (13, 'CORS configuré', 'corrige', "TROUVÉ : la fonction des appels acceptait toutes les adresses (« * ») et la production acceptait localhost. CORRIGÉ : production = adresse de l'application seulement ; une autre adresse reçoit un refus (403). Reste : l'assistant IA accepte encore localhost en production (risque faible, session obligatoire) — corrigé au prochain déploiement de cette fonction."),
    (14, 'Erreurs détaillées coupées', 'corrige', "Les fonctions serveur répondaient déjà par des phrases simples. CORRIGÉ dans l'application : les messages techniques de la base (tables, contraintes) ne sont plus affichés, seulement les phrases écrites pour les utilisateurs."),
    (15, 'console.log propres', 'ok', "Aucun console.log dans l'application (seulement des avertissements d'erreur sans donnée). Nouveau contrôle automatique."),
    (16, 'Message d\'erreur unique', 'corrige', "AVANT : « Mot de passe incorrect (3 essais restants) », « compte bloqué »… MAINTENANT : une seule phrase pour identifiant inconnu, mot de passe faux ou compte bloqué — rien n'indique si un identifiant existe."),
    (17, 'Webhooks signés', 'so', "Sans objet : l'application ne reçoit aucun webhook. Les jetons anti-robot sont vérifiés par le serveur auprès de Cloudflare."),
    (18, 'Dépendances à jour', 'corrige', "supabase-js 2.119.2 → 2.121.0 (application et fonctions serveur). Dependabot ajouté (mises à jour automatiques des outils GitHub)."),
    (19, 'E-mail confirmé', 'corrige', "Les comptes sont créés par la direction (pas d'e-mail réel). TROUVÉ : l'inscription libre était ouverte sur les deux serveurs. CORRIGÉ : la base refuse tout compte qui ne vient pas de la fonction de la direction (testé : refusé sans la marque, accepté avec)."),
    (20, 'Sauvegarde automatique', 'ok', "Sauvegarde chiffrée chaque nuit vers Cloudflare R2. Toutes les sauvegardes de décembre ont réussi."),
]
ETAT = {'ok': ('Conforme', VERT), 'corrige': ('Corrigé', ORANGE), 'so': ('Sans objet', GRIS)}

h = [Paragraph('Audit de sécurité — 20 points', T),
     Paragraph('Build Tracking Pro · version 0.20 · 26 décembre 2026 · serveurs de production et de démonstration', ST)]
n_ok = sum(1 for p in POINTS if p[2] == 'ok'); n_c = sum(1 for p in POINTS if p[2] == 'corrige')
h.append(Paragraph('Résultat', H))
h.append(Paragraph(f"Sur 20 mesures : <b>{n_ok} déjà en place</b>, <b>{n_c} corrigées pendant l'audit</b>, 1 sans objet. "
                   "Trois failles réelles ont été trouvées et fermées : l'<b>inscription libre</b> était ouverte, les <b>sessions n'expiraient pas</b> "
                   "et une fonction acceptait les appels de <b>n'importe quel site</b>. Chaque correction est vérifiée par un test automatique.", C))

lignes = [[Paragraph('#', CH), Paragraph('Mesure', CH), Paragraph('État', CH), Paragraph('Constat et protection', CH)]]
style = [('BACKGROUND', (0, 0), (-1, 0), ENCRE), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
         ('LINEBELOW', (0, 0), (-1, -1), 0.4, FILET), ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4)]
for i, (n, mesure, etat, texte) in enumerate(POINTS, 1):
    lib, coul = ETAT[etat]
    lignes.append([Paragraph(str(n), CE), Paragraph(f'<b>{mesure}</b>', CE),
                   Paragraph(f'<font color="{coul.hexval().replace("0x", "#")}"><b>{lib}</b></font>', CE), Paragraph(texte, CE)])
    if i % 2 == 0: style.append(('BACKGROUND', (0, i), (-1, i), FOND))
tab = Table(lignes, colWidths=[10 * mm, 36 * mm, 23 * mm, 111 * mm], repeatRows=1); tab.setStyle(TableStyle(style))
h += [Spacer(1, 4), tab]

h.append(Paragraph('Preuves (tests automatiques)', H))
for x in ["<b>serveur-audit-securite</b> (17 vérifications) : inscription libre refusée sur les deux serveurs, création de compte par la direction toujours possible, CORS, anti-robot en production, compte désactivé refusé.",
          "<b>serveur-session-expiree</b> (7) : session fermée par le serveur → l'application redemande le mot de passe, puis tout refonctionne.",
          "<b>local-fichiers-surs</b> (20) : 9 fichiers acceptés, 10 fichiers déguisés refusés.",
          "Suite complète relancée : connexion, droits, ventes, messagerie, documents — aucun échec."]:
    h.append(Paragraph(x, PU, bulletText='•'))

h.append(Paragraph('À faire par les concepteurs (hors code)', H))
for x in ["Supabase, production ET démonstration : Authentication → Sign In / Providers → désactiver « Allow new users to sign up » (deuxième barrière, en plus du blocage par la base).",
          "Démonstration : supprimer la fonction d'essai « essai-inscription » (Edge Functions → … → Delete).",
          "Plus tard (offre payante Supabase Pro) : protection contre les mots de passe divulgués, et verrouillage serveur par compte.",
          "Une fois par mois : vérifier les nouvelles versions de supabase-js et relancer les tests."]:
    h.append(Paragraph(x, PU, bulletText='•'))

def pied(c, d):
    c.saveState(); c.setFont('Sans', 7.5); c.setFillColor(DOUX)
    c.drawString(15 * mm, 10 * mm, 'Build Tracking Pro — audit de sécurité 20 points (v0.20) — données fictives, aucun secret')
    c.drawRightString(195 * mm, 10 * mm, f'page {d.page}'); c.restoreState()

SimpleDocTemplate('docs/Audit_securite_20_points.pdf', pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=15 * mm, bottomMargin=16 * mm,
                  title='Audit de sécurité 20 points — Build Tracking Pro', author='Build Tracking Pro').build(h, onFirstPage=pied, onLaterPages=pied)
print('docs/Audit_securite_20_points.pdf écrit')
