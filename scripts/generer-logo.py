"""
scripts/generer-logo.py — Fabrique le logo de Build Tracking Pro (fichiers SVG).

Idée du logo : trois bâtiments de plus en plus hauts (un chantier qui avance, mais aussi
les barres d'un graphique) reliés par une courbe de suivi orange avec ses jalons.
Le dernier jalon est une "cible" : l'objectif atteint.

Utilisation (depuis la racine du projet) :
    pip install fonttools
    python3 scripts/generer-logo.py
Puis, pour les images PNG : node scripts/exporter-logo-png.js

Le texte est converti en tracés : le logo s'affiche à l'identique partout,
même sans la police installée. Police : Inter ExtraBold (licence OFL).
"""

import os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

POLICE = '/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf'
SORTIE = 'logo'

ENCRE = '#0f1b2d'      # bleu nuit
ORANGE = '#e8590c'     # orange chantier
BLANC = '#ffffff'

os.makedirs(SORTIE, exist_ok=True)


def symbole(fond=True, couleur_batiments=BLANC, couleur_suivi=ORANGE, mono=None):
    """Dessin du symbole sur une grille de 512 x 512.
    fond=False : pas de carré de fond (pour poser le symbole sur une couleur).
    mono : une seule couleur pour tout (version monochrome)."""
    b = mono or couleur_batiments
    s = mono or couleur_suivi
    o1, o2 = ('1', '1') if mono else ('.42', '.68')
    parties = []
    if fond:
        parties.append('<defs><linearGradient id="btp-fond" x1="0" y1="0" x2="1" y2="1">'
                       '<stop offset="0" stop-color="#1b2d49"/><stop offset="1" stop-color="#0b1424"/></linearGradient></defs>')
        parties.append('<rect width="512" height="512" rx="116" fill="url(#btp-fond)"/>')
        # Fin liseré clair : l'icône reste visible sur un fond sombre
        parties.append('<rect x="3" y="3" width="506" height="506" rx="113" fill="none" stroke="#ffffff" stroke-opacity=".10" stroke-width="6"/>')
    # Le dessin est légèrement agrandi et recentré dans le carré
    parties.append('<g transform="translate(256 262) scale(1.1) translate(-256 -240)">')
    # Trois bâtiments (de plus en plus hauts) posés sur le sol
    parties.append(f'<rect x="108" y="272" width="80" height="128" rx="10" fill="{b}" fill-opacity="{o1}"/>')
    parties.append(f'<rect x="216" y="206" width="80" height="194" rx="10" fill="{b}" fill-opacity="{o2}"/>')
    parties.append(f'<rect x="324" y="136" width="80" height="264" rx="10" fill="{b}"/>')
    # Fenêtres du grand bâtiment (rappel "chantier")
    if not mono:
        for y in (176, 226, 276, 326):
            parties.append(f'<rect x="346" y="{y}" width="36" height="20" rx="4" fill="{ENCRE}" fill-opacity=".22"/>')
    # Sol
    parties.append(f'<rect x="88" y="392" width="336" height="18" rx="9" fill="{b}"/>')
    # Courbe de suivi et jalons
    parties.append(f'<path d="M148 222 L256 156 L364 84" fill="none" stroke="{s}" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>')
    fond_jalon = ENCRE if not mono else 'none'
    for (x, y) in ((148, 222), (256, 156)):
        parties.append(f'<circle cx="{x}" cy="{y}" r="18" fill="{fond_jalon}" stroke="{s}" stroke-width="12"/>')
    parties.append(f'<circle cx="364" cy="84" r="28" fill="{s}"/>')
    parties.append(f'<circle cx="364" cy="84" r="10" fill="{ENCRE if not mono else BLANC}"/>')
    parties.append('</g>')
    return ''.join(parties)


# --- Texte en tracés ---------------------------------------------------------
police = TTFont(POLICE)
glyphes = police.getGlyphSet()
cmap = police.getBestCmap()
avances = police['hmtx']
upm = police['head'].unitsPerEm


def texte(chaine, x, y_ligne, taille, couleur, espacement=-0.02):
    """Renvoie (svg, largeur) du texte converti en tracés, ligne de base à y_ligne."""
    echelle = taille / upm
    curseur = 0
    morceaux = []
    for c in chaine:
        nom = cmap[ord(c)]
        pen = SVGPathPen(glyphes)
        # Changement de repère : la police a l'axe y vers le haut, le SVG vers le bas
        glyphes[nom].draw(TransformPen(pen, (echelle, 0, 0, -echelle, x + curseur, y_ligne)))
        d = pen.getCommands()
        if d:
            morceaux.append(d)
        curseur += avances[nom][0] * echelle + espacement * taille
    return f'<path fill="{couleur}" d="{" ".join(morceaux)}"/>', curseur - espacement * taille


def ecrire(nom, largeur, hauteur, contenu, titre='Build Tracking Pro'):
    with open(os.path.join(SORTIE, nom), 'w') as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {largeur:.0f} {hauteur:.0f}" '
                f'width="{largeur:.0f}" height="{hauteur:.0f}" role="img" aria-label="{titre}"><title>{titre}</title>{contenu}</svg>\n')


# 1. Symbole seul (icône d'application, avatar, favicon)
ecrire('logo-symbole.svg', 512, 512, symbole())

# 2. Symbole monochrome (tampon, gravure, impression une couleur)
ecrire('logo-symbole-mono.svg', 512, 512, symbole(fond=False, mono=ENCRE))


def horizontal(couleur_texte, nom):
    """Symbole à gauche + nom à droite, sur une ligne."""
    taille = 96
    h_symbole = 180
    marge = 24
    x_texte = marge + h_symbole + 34
    base = marge + h_symbole / 2 + taille * 0.36       # ligne de base centrée sur le symbole
    t1, l1 = texte('Build Tracking ', x_texte, base, taille, couleur_texte)
    t2, l2 = texte('Pro', x_texte + l1, base, taille, ORANGE)
    largeur = x_texte + l1 + l2 + marge
    sym = f'<g transform="translate({marge} {marge}) scale({h_symbole / 512})">{symbole()}</g>'
    ecrire(nom, largeur, h_symbole + 2 * marge, sym + t1 + t2)


# 3. Logo horizontal : fond clair / fond sombre
horizontal(ENCRE, 'logo-horizontal.svg')
horizontal(BLANC, 'logo-horizontal-sombre.svg')


def vertical(couleur_texte, nom):
    """Symbole au-dessus, nom sur deux lignes en dessous (affiche, écran de démarrage)."""
    taille = 84
    t1, l1 = texte('Build Tracking', 0, 0, taille, couleur_texte)
    largeur = l1 + 80
    h_symbole = 260
    x_sym = (largeur - h_symbole) / 2
    y1 = 40 + h_symbole + 40 + taille * 0.73
    t1, _ = texte('Build Tracking', (largeur - l1) / 2, y1, taille, couleur_texte)
    _, lp = texte('PRO', 0, 0, taille * 0.62, ORANGE, espacement=0.18)
    t2, _ = texte('PRO', (largeur - lp) / 2, y1 + taille * 0.95, taille * 0.62, ORANGE, espacement=0.18)
    sym = f'<g transform="translate({x_sym} 40) scale({h_symbole / 512})">{symbole()}</g>'
    ecrire(nom, largeur, y1 + taille * 0.95 + 40, sym + t1 + t2)


# 4. Logo vertical : fond clair / fond sombre
vertical(ENCRE, 'logo-vertical.svg')
vertical(BLANC, 'logo-vertical-sombre.svg')

# 5. Icône "maskable" (Android découpe l'icône en rond ou en goutte) :
#    fond plein jusqu'aux bords, dessin réduit dans la zone de sécurité (80 % au centre)
contenu_masque = ('<rect width="512" height="512" fill="#122036"/>'
                  f'<g transform="translate(76.8 76.8) scale(0.7)">{symbole(fond=False)}</g>')
ecrire('logo-icone-maskable.svg', 512, 512, contenu_masque)

print('Logos SVG écrits dans', SORTIE + '/')
