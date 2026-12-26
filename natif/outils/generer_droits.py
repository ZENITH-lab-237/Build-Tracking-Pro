#!/usr/bin/env python3
"""
Génère lib/donnees/droits.g.dart à partir de js/auth.js (application web) : les applications Windows et
Android appliquent ainsi EXACTEMENT les mêmes droits que le web (et que le serveur, migration 0007).

  python3 natif/outils/generer_droits.py            -> écrit le fichier
  python3 natif/outils/generer_droits.py --verifier -> échoue si le fichier n'est plus à jour (CI)

Lit : ROLES (libellé, pôle), DROITS (action -> rôles) et SEUILS_VALIDATION (montants en FCFA).
"""
import os
import re
import sys

RACINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SOURCE = os.path.join(RACINE, 'js', 'auth.js')
CIBLE = os.path.join(RACINE, 'natif', 'lib', 'donnees', 'droits.g.dart')


def bloc(texte, debut):
    """Contenu entre les accolades qui suivent `debut`"""
    i = texte.index(debut)
    i = texte.index('{', i)
    profondeur, j = 0, i
    while True:
        if texte[j] == '{':
            profondeur += 1
        elif texte[j] == '}':
            profondeur -= 1
            if profondeur == 0:
                return texte[i + 1:j]
        j += 1


def sans_commentaires(t):
    return re.sub(r'//[^\n]*', '', t)


def dart_texte(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def generer():
    js = open(SOURCE, encoding='utf-8').read()
    roles = re.findall(r"(\w+):\s*\{\s*libelle:\s*'((?:[^'\\]|\\.)*)',\s*pole:\s*'([^']*)'\s*\}", bloc(js, 'export const ROLES'))
    droits = re.findall(r"(\w+):\s*\[([^\]]*)\]", sans_commentaires(bloc(js, 'const DROITS')))
    seuils = re.findall(r"(\w+):\s*([\d_]+|Infinity)", bloc(js, 'export const SEUILS_VALIDATION'))
    if len(roles) < 10 or len(droits) < 20 or not seuils:
        sys.exit('Lecture de js/auth.js impossible (format changé ?)')

    lignes = [
        '// FICHIER GÉNÉRÉ par natif/outils/generer_droits.py à partir de js/auth.js : NE PAS MODIFIER À LA MAIN.',
        '// Mêmes droits que l\'application web et que le serveur (règles RLS, migration 0007).',
        '// ignore_for_file: lines_longer_than_80_chars',
        '',
        '/// Rôle : libellé affiché et pôle de l\'entreprise',
        'class InfoRole {',
        '  const InfoRole(this.libelle, this.pole);',
        '  final String libelle;',
        '  final String pole;',
        '}',
        '',
        'const Map<String, InfoRole> roles = {',
    ]
    for cle, libelle, pole in roles:
        lignes.append(f"  '{cle}': InfoRole({dart_texte(libelle.replace(chr(92) + chr(39), chr(39)))}, {dart_texte(pole)}),")
    lignes += ['};', '', '/// Action -> rôles autorisés', 'const Map<String, List<String>> droits = {']
    for action, liste in droits:
        rs = re.findall(r"'(\w+)'", liste)
        lignes.append(f"  '{action}': [{', '.join(dart_texte(r) for r in rs)}],")
    lignes += ['};', '', '/// Montant maximum (FCFA) qu\'un rôle valide seul pour une demande d\'achat (null = sans limite)',
               'const Map<String, int?> seuilsValidation = {']
    for role, v in seuils:
        lignes.append(f"  '{role}': {'null' if v == 'Infinity' else v},")
    lignes += ['};', '']
    return '\n'.join(lignes)


def main():
    contenu = generer()
    if '--verifier' in sys.argv:
        actuel = open(CIBLE, encoding='utf-8').read() if os.path.exists(CIBLE) else ''
        if actuel != contenu:
            sys.exit('natif/lib/donnees/droits.g.dart n\'est plus à jour : lancer python3 natif/outils/generer_droits.py')
        print('Droits natifs identiques au web : OK')
        return
    open(CIBLE, 'w', encoding='utf-8').write(contenu)
    print(f'Écrit : {os.path.relpath(CIBLE, RACINE)}')


if __name__ == '__main__':
    main()
