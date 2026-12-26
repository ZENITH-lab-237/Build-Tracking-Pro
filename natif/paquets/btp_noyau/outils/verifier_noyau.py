#!/usr/bin/env python3
"""
Vérification complète du cœur de sécurité C (à lancer avant chaque mise à jour de Mbed TLS ou du cœur).

  1. compilation stricte (-Wall -Wextra -Werror) de btp_noyau.c ;
  2. test C pur sous AddressSanitizer + UndefinedBehaviorSanitizer (débordements, fuzzing simple) ;
  3. tests Dart (FFI) : vecteurs officiels et compatibilité avec la Web Crypto de l'application web ;
  4. sens inverse : un message chiffré par le cœur C est relu par Web Crypto (Node).

Usage : python3 outils/verifier_noyau.py      (depuis natif/paquets/btp_noyau ; gcc, node et dart requis)
"""
import glob
import os
import subprocess
import sys
import tempfile

ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MBEDTLS = os.path.join(ICI, 'third_party', 'mbedtls')
INCLUDES = ['-I' + os.path.join(ICI, p) for p in ('src', 'src/config', 'third_party/mbedtls/include', 'third_party/mbedtls/library')]


def lancer(etape, commande, **kw):
    print(f'\n=== {etape} ===', flush=True)
    r = subprocess.run(commande, cwd=ICI, **kw)
    if r.returncode != 0:
        sys.exit(f'ÉCHEC : {etape}')


def main():
    sources_mbedtls = sorted(glob.glob(os.path.join(MBEDTLS, 'library', '*.c')))
    with tempfile.TemporaryDirectory() as tmp:
        lancer('1. compilation stricte du cœur', ['gcc', '-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', '-Wshadow', '-Wconversion',
               '-Wno-sign-conversion', *INCLUDES, '-c', 'src/btp_noyau.c', '-o', os.path.join(tmp, 'n.o')])
        exe = os.path.join(tmp, 'test_noyau')
        lancer('2. test C sous sanitizers', ['gcc', '-std=c99', '-O1', '-g', '-fsanitize=address,undefined', '-fno-sanitize-recover=all',
               *INCLUDES, 'src/btp_noyau.c', 'test/test_noyau.c', *sources_mbedtls, '-o', exe])
        lancer('2. exécution', [exe])
        sortie = os.path.join(tmp, 'natif-vers-web.json')
        lancer('3. tests Dart (FFI, compatibilité Web Crypto)', ['dart', 'test', '-r', 'expanded'], env={**os.environ, 'BTP_SORTIE_NATIF': sortie})
        lancer('4. message natif relu par Web Crypto', ['node', 'outils/vecteurs_webcrypto.mjs', 'verifier', sortie])
    print('\nCœur de sécurité : TOUT EST CORRECT')


if __name__ == '__main__':
    main()
