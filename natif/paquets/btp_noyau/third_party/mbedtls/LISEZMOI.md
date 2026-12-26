# Mbed TLS 3.6.5 (sous-ensemble)

Bibliothèque de cryptographie de référence (TrustedFirmware / Arm), licence Apache-2.0 (voir `LICENSE`).

- Source : `https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.5/mbedtls-3.6.5.tar.bz2`
- SHA-256 de l'archive : `4a11f1777bb95bf4ad96721cac945a26e04bf19f57d905f241fe77ebeddf46d8`
- Vérification faite le 26 décembre 2026 : les dossiers `include/` et `library/` de l'archive sont
  identiques à ceux de l'étiquette git `mbedtls-3.6.5` du dépôt officiel.
- Seuls les 19 fichiers `.c` utilisés par `src/btp_noyau.c` sont gardés (AES-GCM, SHA-256, HMAC, HKDF,
  PBKDF2, courbe P-256, CTR-DRBG, entropie du système). Aucun fichier n'est modifié.
- Configuration : `src/config/mbedtls/mbedtls_config.h` (tout le reste de Mbed TLS est désactivé).

Mise à jour (correctifs de sécurité de la branche 3.6 LTS) : remplacer ces fichiers par ceux de la
nouvelle version, mettre à jour ce fichier, puis lancer `python3 outils/verifier_noyau.py`.
