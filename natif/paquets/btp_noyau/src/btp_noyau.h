/*
 * btp_noyau.h — Cœur de sécurité de Build Tracking Pro (applications Windows et Android), en C.
 *
 * Tout ce qui touche aux secrets passe par ce cœur, écrit en C et appuyé sur Mbed TLS 3.6 (bibliothèque
 * de cryptographie de référence, maintenue par TrustedFirmware / Arm, auditée, temps constant) :
 *   - hasard cryptographique (générateur du système : getrandom / BCryptGenRandom, puis CTR-DRBG) ;
 *   - AES-256-GCM (chiffrement authentifié : toute modification du texte chiffré est détectée) ;
 *   - PBKDF2-HMAC-SHA-256 (empreintes de mots de passe et de PIN) et HKDF-SHA-256 ;
 *   - ECDH sur la courbe P-256 (messagerie chiffrée de bout en bout, compatible avec l'application web) ;
 *   - SHA-256, comparaison en temps constant, effacement sûr de la mémoire ;
 *   - contrôle du VRAI type d'un fichier (signature des premiers octets) avant envoi ;
 *   - solidité des mots de passe et des codes PIN (mêmes règles que l'application web).
 *
 * Règles de ce fichier :
 *   - aucune allocation cachée : l'appelant fournit tous les tampons (avec leur taille) ;
 *   - chaque fonction renvoie BTP_OK (0) ou un code d'erreur négatif (jamais d'abandon du programme) ;
 *   - les secrets intermédiaires sont effacés (mbedtls_platform_zeroize) avant de rendre la main.
 *
 * Les formats sont IDENTIQUES à ceux de l'application web (Web Crypto) : un message chiffré sur le
 * téléphone Android se lit dans le navigateur, et inversement.
 */
#ifndef BTP_NOYAU_H
#define BTP_NOYAU_H

#include <stddef.h>
#include <stdint.h>

#if defined(_WIN32)
#define BTP_EXPORT __declspec(dllexport)
#else
#define BTP_EXPORT __attribute__((visibility("default"))) __attribute__((used))
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Codes de retour */
#define BTP_OK                  0
#define BTP_ERR_PARAMETRE      -1   /* pointeur nul, taille invalide */
#define BTP_ERR_HASARD         -2   /* générateur de hasard indisponible */
#define BTP_ERR_CRYPTO         -3   /* erreur interne de Mbed TLS */
#define BTP_ERR_AUTHENTIFICATION -4 /* AES-GCM : données modifiées ou mauvaise clé */
#define BTP_ERR_CLE            -5   /* clé publique ou privée invalide (hors de la courbe...) */

/* Tailles fixes */
#define BTP_TAILLE_CLE_AES      32  /* AES-256 */
#define BTP_TAILLE_IV           12  /* vecteur d'initialisation GCM recommandé */
#define BTP_TAILLE_TAG          16  /* étiquette d'authentification GCM (128 bits, comme Web Crypto) */
#define BTP_TAILLE_SHA256       32
#define BTP_TAILLE_PRIVEE_P256  32
#define BTP_TAILLE_PUBLIQUE_P256 65 /* 0x04 || X (32) || Y (32), forme « non compressée » */
#define BTP_TAILLE_SECRET_P256  32  /* coordonnée X du point partagé (= deriveBits 256 de Web Crypto) */
#define BTP_VERSION_SCELLE      1   /* format des données scellées : version || iv || chiffré || tag */
#define BTP_SURCOUT_SCELLE      (1 + BTP_TAILLE_IV + BTP_TAILLE_TAG)

/** Version du cœur (texte constant, ex. « 1.0.0 (Mbed TLS 3.6.5) ») */
BTP_EXPORT const char *btp_version(void);

/** Vérifie le cœur au démarrage (vecteurs de test officiels AES-GCM, SHA-256, HKDF, P-256). BTP_OK si tout est juste. */
BTP_EXPORT int btp_auto_test(void);

/* ---------------------------------- Outils ---------------------------------- */
/** Remplit sortie de n octets de hasard cryptographique */
BTP_EXPORT int btp_aleatoire(uint8_t *sortie, size_t n);
/** Efface n octets de façon sûre (le compilateur ne peut pas supprimer l'effacement) */
BTP_EXPORT void btp_effacer(void *p, size_t n);
/** 1 si les n octets sont égaux, 0 sinon ; durée indépendante du contenu */
BTP_EXPORT int btp_egal(const uint8_t *a, const uint8_t *b, size_t n);
/** SHA-256 */
BTP_EXPORT int btp_sha256(const uint8_t *donnees, size_t n, uint8_t sortie[BTP_TAILLE_SHA256]);

/* ---------------------------------- Dérivation de clés ---------------------------------- */
/** PBKDF2-HMAC-SHA-256 (empreinte d'un mot de passe ou d'un PIN) ; iterations >= 1 */
BTP_EXPORT int btp_pbkdf2_sha256(const uint8_t *mdp, size_t n_mdp, const uint8_t *sel, size_t n_sel,
                                 uint32_t iterations, uint8_t *sortie, size_t n_sortie);
/** HKDF-SHA-256 (RFC 5869) */
BTP_EXPORT int btp_hkdf_sha256(const uint8_t *secret, size_t n_secret, const uint8_t *sel, size_t n_sel,
                               const uint8_t *info, size_t n_info, uint8_t *sortie, size_t n_sortie);

/* ---------------------------------- AES-256-GCM ---------------------------------- */
/** Chiffre : sortie = chiffré || tag (n + 16 octets), comme Web Crypto. aad peut être nul. */
BTP_EXPORT int btp_aes_gcm_chiffrer(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t iv[BTP_TAILLE_IV],
                                    const uint8_t *aad, size_t n_aad, const uint8_t *clair, size_t n,
                                    uint8_t *sortie);
/** Déchiffre entree = chiffré || tag (n >= 16) ; sortie reçoit n - 16 octets. BTP_ERR_AUTHENTIFICATION si altéré. */
BTP_EXPORT int btp_aes_gcm_dechiffrer(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t iv[BTP_TAILLE_IV],
                                      const uint8_t *aad, size_t n_aad, const uint8_t *entree, size_t n,
                                      uint8_t *sortie);
/** Scelle (chiffrement local) : sortie = version (1) || iv (12, hasard) || chiffré || tag ; n + 29 octets */
BTP_EXPORT int btp_sceller(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t *aad, size_t n_aad,
                           const uint8_t *clair, size_t n, uint8_t *sortie);
/** Ouvre des données scellées (n >= 29) ; sortie reçoit n - 29 octets */
BTP_EXPORT int btp_desceller(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t *aad, size_t n_aad,
                             const uint8_t *entree, size_t n, uint8_t *sortie);

/* ---------------------------------- ECDH P-256 ---------------------------------- */
/** Nouvelle paire de clés (clé privée 32 octets, clé publique non compressée 65 octets) */
BTP_EXPORT int btp_p256_generer(uint8_t prive[BTP_TAILLE_PRIVEE_P256], uint8_t publique[BTP_TAILLE_PUBLIQUE_P256]);
/** Recalcule la clé publique d'une clé privée (contrôle d'intégrité de la clé gardée) */
BTP_EXPORT int btp_p256_publique(const uint8_t prive[BTP_TAILLE_PRIVEE_P256], uint8_t publique[BTP_TAILLE_PUBLIQUE_P256]);
/** Secret partagé = X(prive · publique_autre). La clé publique reçue est vérifiée (point sur la courbe). */
BTP_EXPORT int btp_p256_secret(const uint8_t prive[BTP_TAILLE_PRIVEE_P256],
                               const uint8_t publique_autre[BTP_TAILLE_PUBLIQUE_P256],
                               uint8_t secret[BTP_TAILLE_SECRET_P256]);

/* ---------------------------------- Contrôles ---------------------------------- */
/* Résultats de btp_verifier_fichier */
#define BTP_FICHIER_OK              0
#define BTP_FICHIER_VIDE            1
#define BTP_FICHIER_PROG_WINDOWS    2
#define BTP_FICHIER_PROG_LINUX      3
#define BTP_FICHIER_PROG_MAC        4
#define BTP_FICHIER_SCRIPT          5
#define BTP_FICHIER_TEXTE_BINAIRE   6
#define BTP_FICHIER_PAGE_WEB        7
#define BTP_FICHIER_TYPE_REFUSE     8
#define BTP_FICHIER_NON_CONFORME    9
/**
 * Vérifie que les premiers octets d'un fichier (8 Ko conseillés) correspondent à son extension
 * (sans point, minuscules ou majuscules). Programmes, scripts et pages web déguisés sont refusés.
 */
BTP_EXPORT int btp_verifier_fichier(const char *extension, const uint8_t *debut, size_t n);

/* Résultats de btp_solidite_mdp */
#define BTP_MDP_OK          0
#define BTP_MDP_COURT       1  /* moins de 10 caractères */
#define BTP_MDP_CASSE       2  /* il manque une minuscule ou une majuscule */
#define BTP_MDP_CHIFFRE     3
#define BTP_MDP_SYMBOLE     4
/** Solidité d'un mot de passe (texte UTF-8 terminé par 0) : mêmes règles que js/auth.js */
BTP_EXPORT int btp_solidite_mdp(const char *mdp_utf8);

/* Résultats de btp_verifier_pin */
#define BTP_PIN_OK          0
#define BTP_PIN_FORMAT      1  /* 4 à 6 chiffres */
#define BTP_PIN_REPETE      2  /* 1111 */
#define BTP_PIN_SUITE       3  /* 1234, 9876 */
#define BTP_PIN_ANNEE       4  /* 1987, 2024 */
/** Refuse les PIN trop faciles à deviner : mêmes règles que js/deverrouillage.js */
BTP_EXPORT int btp_verifier_pin(const char *pin);

#ifdef __cplusplus
}
#endif
#endif /* BTP_NOYAU_H */
