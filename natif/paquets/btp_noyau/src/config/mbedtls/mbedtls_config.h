/*
 * Configuration MINIMALE de Mbed TLS pour le cœur de Build Tracking Pro.
 * Seuls les modules utilisés sont compilés (moins de code = moins de surface d'attaque) :
 * AES-GCM, SHA-256, HMAC, HKDF, PBKDF2, ECDH P-256, générateur CTR-DRBG + entropie du système.
 * Pas de TLS, pas de X.509, pas de RSA, pas de fichiers, pas de réseau.
 *
 * Ce fichier REMPLACE la configuration par défaut de Mbed TLS : « mbedtls/build_info.h » inclut
 * "mbedtls/mbedtls_config.h", que le compilateur trouve ici (dossier src/config placé dans les chemins
 * d'inclusion ; le fichier d'origine n'est pas recopié dans third_party). Aucune option -D à passer.
 */
#ifndef BTP_MBEDTLS_CONFIG_H
#define BTP_MBEDTLS_CONFIG_H

/* Plateforme */
#define MBEDTLS_HAVE_ASM
#define MBEDTLS_HAVE_TIME
#define MBEDTLS_DEPRECATED_REMOVED

/* AES (accélération matérielle quand le processeur la propose : AES-NI sur PC, extensions ARMv8 sur Android) */
#define MBEDTLS_AES_C
#define MBEDTLS_AESNI_C
#define MBEDTLS_AESCE_C
#define MBEDTLS_GCM_C
#define MBEDTLS_CIPHER_C

/* Empreintes et dérivation */
#define MBEDTLS_SHA256_C
#define MBEDTLS_MD_C
#define MBEDTLS_HKDF_C
#define MBEDTLS_PKCS5_C

/* Courbe elliptique P-256 (ECDH calculé dans btp_noyau.c avec mbedtls_ecp_mul) */
#define MBEDTLS_BIGNUM_C
#define MBEDTLS_ECP_C
#define MBEDTLS_ECP_DP_SECP256R1_ENABLED
#define MBEDTLS_ECP_NIST_OPTIM

/* Hasard : entropie du système d'exploitation + CTR-DRBG (AES-256) */
#define MBEDTLS_ENTROPY_C
#define MBEDTLS_CTR_DRBG_C

#endif /* BTP_MBEDTLS_CONFIG_H */
