# btp_noyau — cœur de sécurité en C

Toute la cryptographie des applications Windows et Android de Build Tracking Pro passe par ce cœur
écrit en **C** (fichier `src/btp_noyau.c`), appuyé sur **Mbed TLS 3.6.5** (sous-ensemble vendu dans
`third_party/mbedtls`, configuration minimale `src/config/mbedtls/mbedtls_config.h`).

| Fonction | Usage dans l'application |
|---|---|
| AES-256-GCM, scellé local | données gardées sur l'appareil, pièces jointes, messages |
| PBKDF2-HMAC-SHA-256 (600 000 itérations) | empreinte locale du mot de passe et du PIN |
| ECDH P-256 + HKDF-SHA-256 | messagerie chiffrée de bout en bout, **compatible avec l'application web** |
| SHA-256, comparaison en temps constant, effacement sûr | codes de sécurité, vérifications |
| contrôle du vrai type d'un fichier | refus des programmes et scripts déguisés avant envoi |
| solidité des mots de passe et des PIN | mêmes règles que le web |

Le C est compilé automatiquement pour chaque plateforme par `hook/build.dart` (« native assets » de Dart) :
clang du NDK pour Android, MSVC pour Windows, gcc/clang pour Linux et les tests.
Au démarrage, l'application lance `btp_auto_test()` (vecteurs officiels FIPS / RFC / NIST) et refuse de
s'ouvrir si un seul résultat est faux.

Vérification complète : `python3 outils/verifier_noyau.py` (compilation stricte, test C sous
AddressSanitizer/UBSan avec fuzzing simple, tests Dart, compatibilité Web Crypto dans les deux sens).
