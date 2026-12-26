/*
 * btp_noyau.c — Cœur de sécurité de Build Tracking Pro (voir btp_noyau.h pour le rôle de chaque fonction).
 *
 * Écrit en C99 portable : Android (NDK, clang), Windows (MSVC), Linux (gcc / clang).
 * Toute la cryptographie vient de Mbed TLS 3.6 (aucun algorithme « maison »).
 */
#include "btp_noyau.h"

#include <string.h>

#include "mbedtls/constant_time.h"
#include "mbedtls/ctr_drbg.h"
#include "mbedtls/ecp.h"
#include "mbedtls/entropy.h"
#include "mbedtls/gcm.h"
#include "mbedtls/hkdf.h"
#include "mbedtls/md.h"
#include "mbedtls/pkcs5.h"
#include "mbedtls/platform_util.h"
#include "mbedtls/sha256.h"

#define BTP_VERSION_TEXTE "1.0.0 (Mbed TLS 3.6.5)"

const char *btp_version(void) { return BTP_VERSION_TEXTE; }

/* ======================================================================================
 * Hasard
 * Un générateur CTR-DRBG neuf à chaque appel, semé par l'entropie du système : aucun état
 * partagé, donc aucun risque entre deux fils d'exécution (isolats Dart) appelant en même temps.
 * ====================================================================================== */
typedef struct {
  mbedtls_entropy_context entropie;
  mbedtls_ctr_drbg_context drbg;
} btp_hasard;

static int hasard_ouvrir(btp_hasard *h) {
  static const unsigned char perso[] = "btp-noyau";
  mbedtls_entropy_init(&h->entropie);
  mbedtls_ctr_drbg_init(&h->drbg);
  if (mbedtls_ctr_drbg_seed(&h->drbg, mbedtls_entropy_func, &h->entropie, perso, sizeof(perso) - 1) != 0) {
    mbedtls_ctr_drbg_free(&h->drbg);
    mbedtls_entropy_free(&h->entropie);
    return BTP_ERR_HASARD;
  }
  return BTP_OK;
}

static void hasard_fermer(btp_hasard *h) {
  mbedtls_ctr_drbg_free(&h->drbg);
  mbedtls_entropy_free(&h->entropie);
}

int btp_aleatoire(uint8_t *sortie, size_t n) {
  btp_hasard h;
  int r;
  size_t fait = 0;
  if (sortie == NULL && n > 0) return BTP_ERR_PARAMETRE;
  if (n == 0) return BTP_OK;
  if ((r = hasard_ouvrir(&h)) != BTP_OK) return r;
  while (fait < n) {
    size_t bloc = n - fait > MBEDTLS_CTR_DRBG_MAX_REQUEST ? MBEDTLS_CTR_DRBG_MAX_REQUEST : n - fait;
    if (mbedtls_ctr_drbg_random(&h.drbg, sortie + fait, bloc) != 0) { r = BTP_ERR_HASARD; break; }
    fait += bloc;
  }
  hasard_fermer(&h);
  if (r != BTP_OK) mbedtls_platform_zeroize(sortie, n);
  return r;
}

/* ======================================================================================
 * Outils
 * ====================================================================================== */
void btp_effacer(void *p, size_t n) {
  if (p != NULL && n > 0) mbedtls_platform_zeroize(p, n);
}

int btp_egal(const uint8_t *a, const uint8_t *b, size_t n) {
  if (n == 0) return 1;
  if (a == NULL || b == NULL) return 0;
  return mbedtls_ct_memcmp(a, b, n) == 0 ? 1 : 0;
}

int btp_sha256(const uint8_t *donnees, size_t n, uint8_t sortie[BTP_TAILLE_SHA256]) {
  if ((donnees == NULL && n > 0) || sortie == NULL) return BTP_ERR_PARAMETRE;
  return mbedtls_sha256(donnees, n, sortie, 0) == 0 ? BTP_OK : BTP_ERR_CRYPTO;
}

/* ======================================================================================
 * Dérivation de clés
 * ====================================================================================== */
int btp_pbkdf2_sha256(const uint8_t *mdp, size_t n_mdp, const uint8_t *sel, size_t n_sel,
                      uint32_t iterations, uint8_t *sortie, size_t n_sortie) {
  if ((mdp == NULL && n_mdp > 0) || (sel == NULL && n_sel > 0) || sortie == NULL || n_sortie == 0 || iterations == 0)
    return BTP_ERR_PARAMETRE;
  if (n_sortie > 0xffffffffu) return BTP_ERR_PARAMETRE;
  return mbedtls_pkcs5_pbkdf2_hmac_ext(MBEDTLS_MD_SHA256, mdp, n_mdp, sel, n_sel, iterations,
                                       (uint32_t)n_sortie, sortie) == 0 ? BTP_OK : BTP_ERR_CRYPTO;
}

int btp_hkdf_sha256(const uint8_t *secret, size_t n_secret, const uint8_t *sel, size_t n_sel,
                    const uint8_t *info, size_t n_info, uint8_t *sortie, size_t n_sortie) {
  const mbedtls_md_info_t *md = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if ((secret == NULL && n_secret > 0) || (sel == NULL && n_sel > 0) || (info == NULL && n_info > 0) ||
      sortie == NULL || n_sortie == 0 || n_sortie > 255 * 32 || md == NULL)
    return BTP_ERR_PARAMETRE;
  return mbedtls_hkdf(md, sel, n_sel, secret, n_secret, info, n_info, sortie, n_sortie) == 0 ? BTP_OK : BTP_ERR_CRYPTO;
}

/* ======================================================================================
 * AES-256-GCM
 * ====================================================================================== */
int btp_aes_gcm_chiffrer(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t iv[BTP_TAILLE_IV],
                         const uint8_t *aad, size_t n_aad, const uint8_t *clair, size_t n, uint8_t *sortie) {
  mbedtls_gcm_context gcm;
  int r;
  if (cle == NULL || iv == NULL || sortie == NULL || (clair == NULL && n > 0) || (aad == NULL && n_aad > 0))
    return BTP_ERR_PARAMETRE;
  mbedtls_gcm_init(&gcm);
  r = mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, cle, 256);
  if (r == 0)
    r = mbedtls_gcm_crypt_and_tag(&gcm, MBEDTLS_GCM_ENCRYPT, n, iv, BTP_TAILLE_IV, aad, n_aad,
                                  clair, sortie, BTP_TAILLE_TAG, sortie + n);
  mbedtls_gcm_free(&gcm);
  if (r != 0) { mbedtls_platform_zeroize(sortie, n + BTP_TAILLE_TAG); return BTP_ERR_CRYPTO; }
  return BTP_OK;
}

int btp_aes_gcm_dechiffrer(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t iv[BTP_TAILLE_IV],
                           const uint8_t *aad, size_t n_aad, const uint8_t *entree, size_t n, uint8_t *sortie) {
  mbedtls_gcm_context gcm;
  int r;
  size_t n_clair;
  if (cle == NULL || iv == NULL || entree == NULL || n < BTP_TAILLE_TAG || (aad == NULL && n_aad > 0) ||
      (sortie == NULL && n > BTP_TAILLE_TAG))
    return BTP_ERR_PARAMETRE;
  n_clair = n - BTP_TAILLE_TAG;
  mbedtls_gcm_init(&gcm);
  r = mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, cle, 256);
  if (r == 0)
    r = mbedtls_gcm_auth_decrypt(&gcm, n_clair, iv, BTP_TAILLE_IV, aad, n_aad, entree + n_clair,
                                 BTP_TAILLE_TAG, entree, sortie);
  mbedtls_gcm_free(&gcm);
  if (r == MBEDTLS_ERR_GCM_AUTH_FAILED) return BTP_ERR_AUTHENTIFICATION; /* Mbed TLS a déjà effacé la sortie */
  if (r != 0) { if (sortie) mbedtls_platform_zeroize(sortie, n_clair); return BTP_ERR_CRYPTO; }
  return BTP_OK;
}

int btp_sceller(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t *aad, size_t n_aad,
                const uint8_t *clair, size_t n, uint8_t *sortie) {
  int r;
  if (sortie == NULL) return BTP_ERR_PARAMETRE;
  sortie[0] = BTP_VERSION_SCELLE;
  if ((r = btp_aleatoire(sortie + 1, BTP_TAILLE_IV)) != BTP_OK) return r;
  return btp_aes_gcm_chiffrer(cle, sortie + 1, aad, n_aad, clair, n, sortie + 1 + BTP_TAILLE_IV);
}

int btp_desceller(const uint8_t cle[BTP_TAILLE_CLE_AES], const uint8_t *aad, size_t n_aad,
                  const uint8_t *entree, size_t n, uint8_t *sortie) {
  if (entree == NULL || n < BTP_SURCOUT_SCELLE) return BTP_ERR_PARAMETRE;
  if (entree[0] != BTP_VERSION_SCELLE) return BTP_ERR_AUTHENTIFICATION;
  return btp_aes_gcm_dechiffrer(cle, entree + 1, aad, n_aad, entree + 1 + BTP_TAILLE_IV,
                                n - 1 - BTP_TAILLE_IV, sortie);
}

/* ======================================================================================
 * ECDH P-256
 * ====================================================================================== */
int btp_p256_generer(uint8_t prive[BTP_TAILLE_PRIVEE_P256], uint8_t publique[BTP_TAILLE_PUBLIQUE_P256]) {
  mbedtls_ecp_group grp;
  mbedtls_mpi d;
  mbedtls_ecp_point Q;
  btp_hasard h;
  size_t lg = 0;
  int r;
  if (prive == NULL || publique == NULL) return BTP_ERR_PARAMETRE;
  if ((r = hasard_ouvrir(&h)) != BTP_OK) return r;
  mbedtls_ecp_group_init(&grp);
  mbedtls_mpi_init(&d);
  mbedtls_ecp_point_init(&Q);
  r = mbedtls_ecp_group_load(&grp, MBEDTLS_ECP_DP_SECP256R1);
  if (r == 0) r = mbedtls_ecp_gen_keypair(&grp, &d, &Q, mbedtls_ctr_drbg_random, &h.drbg);
  if (r == 0) r = mbedtls_mpi_write_binary(&d, prive, BTP_TAILLE_PRIVEE_P256);
  if (r == 0) r = mbedtls_ecp_point_write_binary(&grp, &Q, MBEDTLS_ECP_PF_UNCOMPRESSED, &lg, publique, BTP_TAILLE_PUBLIQUE_P256);
  if (r == 0 && lg != BTP_TAILLE_PUBLIQUE_P256) r = -1;
  mbedtls_ecp_point_free(&Q);
  mbedtls_mpi_free(&d); /* mbedtls_mpi_free efface la mémoire du nombre */
  mbedtls_ecp_group_free(&grp);
  hasard_fermer(&h);
  if (r != 0) {
    mbedtls_platform_zeroize(prive, BTP_TAILLE_PRIVEE_P256);
    return BTP_ERR_CRYPTO;
  }
  return BTP_OK;
}

/* Charge une clé privée et vérifie qu'elle est dans l'intervalle [1, n-1] */
static int charger_prive(mbedtls_ecp_group *grp, mbedtls_mpi *d, const uint8_t prive[BTP_TAILLE_PRIVEE_P256]) {
  if (mbedtls_mpi_read_binary(d, prive, BTP_TAILLE_PRIVEE_P256) != 0) return BTP_ERR_CRYPTO;
  return mbedtls_ecp_check_privkey(grp, d) == 0 ? BTP_OK : BTP_ERR_CLE;
}

int btp_p256_publique(const uint8_t prive[BTP_TAILLE_PRIVEE_P256], uint8_t publique[BTP_TAILLE_PUBLIQUE_P256]) {
  mbedtls_ecp_group grp;
  mbedtls_mpi d;
  mbedtls_ecp_point Q;
  btp_hasard h;
  size_t lg = 0;
  int r;
  if (prive == NULL || publique == NULL) return BTP_ERR_PARAMETRE;
  if ((r = hasard_ouvrir(&h)) != BTP_OK) return r;
  mbedtls_ecp_group_init(&grp);
  mbedtls_mpi_init(&d);
  mbedtls_ecp_point_init(&Q);
  r = mbedtls_ecp_group_load(&grp, MBEDTLS_ECP_DP_SECP256R1) == 0 ? BTP_OK : BTP_ERR_CRYPTO;
  if (r == BTP_OK) r = charger_prive(&grp, &d, prive);
  /* Le générateur de hasard sert à « masquer » le calcul (protection contre les attaques par mesure du temps) */
  if (r == BTP_OK && mbedtls_ecp_mul(&grp, &Q, &d, &grp.G, mbedtls_ctr_drbg_random, &h.drbg) != 0) r = BTP_ERR_CRYPTO;
  if (r == BTP_OK && (mbedtls_ecp_point_write_binary(&grp, &Q, MBEDTLS_ECP_PF_UNCOMPRESSED, &lg, publique,
                                                     BTP_TAILLE_PUBLIQUE_P256) != 0 || lg != BTP_TAILLE_PUBLIQUE_P256))
    r = BTP_ERR_CRYPTO;
  mbedtls_ecp_point_free(&Q);
  mbedtls_mpi_free(&d);
  mbedtls_ecp_group_free(&grp);
  hasard_fermer(&h);
  return r;
}

int btp_p256_secret(const uint8_t prive[BTP_TAILLE_PRIVEE_P256], const uint8_t publique_autre[BTP_TAILLE_PUBLIQUE_P256],
                    uint8_t secret[BTP_TAILLE_SECRET_P256]) {
  mbedtls_ecp_group grp;
  mbedtls_mpi d;
  mbedtls_ecp_point Q, R;
  btp_hasard h;
  int r;
  if (prive == NULL || publique_autre == NULL || secret == NULL) return BTP_ERR_PARAMETRE;
  if (publique_autre[0] != 0x04) return BTP_ERR_CLE; /* seule la forme non compressée est acceptée */
  if ((r = hasard_ouvrir(&h)) != BTP_OK) return r;
  mbedtls_ecp_group_init(&grp);
  mbedtls_mpi_init(&d);
  mbedtls_ecp_point_init(&Q);
  mbedtls_ecp_point_init(&R);
  r = mbedtls_ecp_group_load(&grp, MBEDTLS_ECP_DP_SECP256R1) == 0 ? BTP_OK : BTP_ERR_CRYPTO;
  if (r == BTP_OK) r = charger_prive(&grp, &d, prive);
  /* La clé reçue doit être un vrai point de la courbe (sinon : attaque par « courbe invalide ») */
  if (r == BTP_OK && (mbedtls_ecp_point_read_binary(&grp, &Q, publique_autre, BTP_TAILLE_PUBLIQUE_P256) != 0 ||
                      mbedtls_ecp_check_pubkey(&grp, &Q) != 0))
    r = BTP_ERR_CLE;
  if (r == BTP_OK && mbedtls_ecp_mul(&grp, &R, &d, &Q, mbedtls_ctr_drbg_random, &h.drbg) != 0) r = BTP_ERR_CRYPTO;
  if (r == BTP_OK && mbedtls_ecp_is_zero(&R)) r = BTP_ERR_CLE;
  if (r == BTP_OK && mbedtls_mpi_write_binary(&R.MBEDTLS_PRIVATE(X), secret, BTP_TAILLE_SECRET_P256) != 0) r = BTP_ERR_CRYPTO;
  mbedtls_ecp_point_free(&R);
  mbedtls_ecp_point_free(&Q);
  mbedtls_mpi_free(&d);
  mbedtls_ecp_group_free(&grp);
  hasard_fermer(&h);
  if (r != BTP_OK) mbedtls_platform_zeroize(secret, BTP_TAILLE_SECRET_P256);
  return r;
}

/* ======================================================================================
 * Contrôle du vrai type d'un fichier (portage de js/fichiers-surs.js)
 * ====================================================================================== */
static int commence_par(const uint8_t *o, size_t n, const uint8_t *sig, size_t n_sig, size_t decalage) {
  if (decalage + n_sig > n) return 0;
  return memcmp(o + decalage, sig, n_sig) == 0;
}

static int contient(const uint8_t *o, size_t n, const char *texte, size_t jusqua) {
  size_t lg = strlen(texte), i, fin = n < jusqua ? n : jusqua;
  for (i = 0; i + lg <= fin; i++)
    if (memcmp(o + i, texte, lg) == 0) return 1;
  return 0;
}

static char minuscule(char c) { return (c >= 'A' && c <= 'Z') ? (char)(c - 'A' + 'a') : c; }

static int ext_egale(const char *ext, const char *attendue) {
  size_t i;
  for (i = 0; ext[i] && attendue[i]; i++)
    if (minuscule(ext[i]) != attendue[i]) return 0;
  return ext[i] == 0 && attendue[i] == 0;
}

static int ext_parmi(const char *ext, const char *const *liste) {
  for (; *liste; liste++)
    if (ext_egale(ext, *liste)) return 1;
  return 0;
}

/* Le début d'un texte (après espaces et marque UTF-8) est-il une page web ou un script ? */
static int debut_web(const uint8_t *o, size_t n) {
  static const char *const balises[] = {"<!doctype", "<html", "<script", "<svg", "<?xml", "<iframe", "<body",
                                        "<head", "<object", "<embed", NULL};
  size_t i = 0, k, j;
  if (n >= 3 && o[0] == 0xef && o[1] == 0xbb && o[2] == 0xbf) i = 3;
  while (i < n && (o[i] == ' ' || o[i] == '\t' || o[i] == '\r' || o[i] == '\n' || o[i] == '\f' || o[i] == '\v')) i++;
  for (k = 0; balises[k]; k++) {
    size_t lg = strlen(balises[k]);
    if (i + lg > n) continue;
    for (j = 0; j < lg; j++)
      if (minuscule((char)o[i + j]) != balises[k][j]) break;
    if (j == lg) return 1;
  }
  return 0;
}

int btp_verifier_fichier(const char *extension, const uint8_t *debut, size_t n) {
  static const uint8_t OLE[] = {0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1};
  static const uint8_t ZIP[] = {0x50, 0x4b, 0x03, 0x04};
  static const uint8_t ZIP_VIDE[] = {0x50, 0x4b, 0x05, 0x06};
  static const uint8_t JPG[] = {0xff, 0xd8, 0xff};
  static const uint8_t PNG[] = {0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a};
  static const uint8_t RIFF[] = {'R', 'I', 'F', 'F'};
  static const uint8_t WEBP[] = {'W', 'E', 'B', 'P'};
  static const uint8_t AC1[] = {'A', 'C', '1'};
  static const uint8_t MZ[] = {0x4d, 0x5a};
  static const uint8_t ELF[] = {0x7f, 0x45, 0x4c, 0x46};
  static const uint8_t MACHO[] = {0xcf, 0xfa, 0xed, 0xfe};
  static const uint8_t SHEBANG[] = {0x23, 0x21};
  static const char *const textes[] = {"txt", "csv", "dxf", NULL};
  static const char *const ole[] = {"doc", "xls", "ppt", NULL};
  static const char *const zip[] = {"docx", "xlsx", "pptx", "odt", "ods", NULL};
  size_t i, lim;
  const char *ext = extension ? extension : "";

  if (debut == NULL || n == 0) return BTP_FICHIER_VIDE;
  if (commence_par(debut, n, MZ, sizeof MZ, 0)) return BTP_FICHIER_PROG_WINDOWS;
  if (commence_par(debut, n, ELF, sizeof ELF, 0)) return BTP_FICHIER_PROG_LINUX;
  if (commence_par(debut, n, MACHO, sizeof MACHO, 0)) return BTP_FICHIER_PROG_MAC;
  if (commence_par(debut, n, SHEBANG, sizeof SHEBANG, 0)) return BTP_FICHIER_SCRIPT;

  if (ext_parmi(ext, textes)) {
    for (i = 0; i < n; i++)
      if (debut[i] == 0) return BTP_FICHIER_TEXTE_BINAIRE;
    lim = n < 512 ? n : 512;
    return debut_web(debut, lim) ? BTP_FICHIER_PAGE_WEB : BTP_FICHIER_OK;
  }
  if (ext_egale(ext, "pdf")) return contient(debut, n, "%PDF-", 1024) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_parmi(ext, ole)) return commence_par(debut, n, OLE, sizeof OLE, 0) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_parmi(ext, zip)) return commence_par(debut, n, ZIP, sizeof ZIP, 0) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_egale(ext, "zip"))
    return (commence_par(debut, n, ZIP, sizeof ZIP, 0) || commence_par(debut, n, ZIP_VIDE, sizeof ZIP_VIDE, 0))
               ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_egale(ext, "jpg") || ext_egale(ext, "jpeg"))
    return commence_par(debut, n, JPG, sizeof JPG, 0) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_egale(ext, "png")) return commence_par(debut, n, PNG, sizeof PNG, 0) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_egale(ext, "webp"))
    return (commence_par(debut, n, RIFF, sizeof RIFF, 0) && commence_par(debut, n, WEBP, sizeof WEBP, 8))
               ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  if (ext_egale(ext, "dwg")) return commence_par(debut, n, AC1, sizeof AC1, 0) ? BTP_FICHIER_OK : BTP_FICHIER_NON_CONFORME;
  return BTP_FICHIER_TYPE_REFUSE;
}

/* ======================================================================================
 * Mots de passe et PIN (mêmes règles que l'application web)
 * ====================================================================================== */
int btp_solidite_mdp(const char *mdp) {
  const unsigned char *p = (const unsigned char *)mdp;
  size_t unites = 0; /* longueur comptée comme en JavaScript (unités UTF-16) */
  int min = 0, maj = 0, chiffre = 0, symbole = 0;
  if (p == NULL) return BTP_MDP_COURT;
  for (; *p; p++) {
    unsigned char c = *p;
    if ((c & 0xc0) == 0x80) continue;  /* octet de suite UTF-8 */
    unites += (c >= 0xf0) ? 2 : 1;     /* caractère hors du plan de base : 2 unités UTF-16 */
    if (c >= 'a' && c <= 'z') min = 1;
    else if (c >= 'A' && c <= 'Z') maj = 1;
    else if (c >= '0' && c <= '9') chiffre = 1;
    else symbole = 1;                  /* tout le reste, accents compris, comme /[^A-Za-z0-9]/ */
  }
  if (unites < 10) return BTP_MDP_COURT;
  if (!min || !maj) return BTP_MDP_CASSE;
  if (!chiffre) return BTP_MDP_CHIFFRE;
  if (!symbole) return BTP_MDP_SYMBOLE;
  return BTP_MDP_OK;
}

int btp_verifier_pin(const char *pin) {
  static const char suite[] = "0123456789012345";
  static const char suite_inverse[] = "5432109876543210";
  size_t n, i;
  int repete = 1;
  if (pin == NULL) return BTP_PIN_FORMAT;
  n = strlen(pin);
  if (n < 4 || n > 6) return BTP_PIN_FORMAT;
  for (i = 0; i < n; i++)
    if (pin[i] < '0' || pin[i] > '9') return BTP_PIN_FORMAT;
  for (i = 1; i < n; i++)
    if (pin[i] != pin[0]) repete = 0;
  if (repete) return BTP_PIN_REPETE;
  if (strstr(suite, pin) || strstr(suite_inverse, pin)) return BTP_PIN_SUITE;
  if (n == 4 && ((pin[0] == '1' && pin[1] == '9') || (pin[0] == '2' && pin[1] == '0'))) return BTP_PIN_ANNEE;
  return BTP_PIN_OK;
}

/* ======================================================================================
 * Auto-test au démarrage : vecteurs officiels. Si un seul résultat est faux (bibliothèque
 * abîmée, mauvaise compilation), l'application refuse de démarrer plutôt que de mal chiffrer.
 * ====================================================================================== */
static int hex(const char *h, uint8_t *o, size_t n) {
  size_t i;
  for (i = 0; i < n; i++) {
    unsigned v = 0, k;
    for (k = 0; k < 2; k++) {
      char c = h[2 * i + k];
      v <<= 4;
      if (c >= '0' && c <= '9') v |= (unsigned)(c - '0');
      else if (c >= 'a' && c <= 'f') v |= (unsigned)(c - 'a' + 10);
      else return -1;
    }
    o[i] = (uint8_t)v;
  }
  return 0;
}

int btp_auto_test(void) {
  uint8_t a[64], b[64], c[80], d[80];
  /* SHA-256("abc") — FIPS 180-2 */
  if (btp_sha256((const uint8_t *)"abc", 3, a) != BTP_OK) return BTP_ERR_CRYPTO;
  hex("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", b, 32);
  if (!btp_egal(a, b, 32)) return BTP_ERR_CRYPTO;

  /* HKDF-SHA-256 — RFC 5869, cas de test 1 */
  {
    uint8_t ikm[22], sel[13], info[10];
    memset(ikm, 0x0b, sizeof ikm);
    hex("000102030405060708090a0b0c", sel, 13);
    hex("f0f1f2f3f4f5f6f7f8f9", info, 10);
    if (btp_hkdf_sha256(ikm, 22, sel, 13, info, 10, a, 42) != BTP_OK) return BTP_ERR_CRYPTO;
    hex("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865", b, 42);
    if (!btp_egal(a, b, 42)) return BTP_ERR_CRYPTO;
  }

  /* PBKDF2-HMAC-SHA-256 — RFC 7914 §11 (« passwd », « salt », 1 itération, 64 octets) */
  if (btp_pbkdf2_sha256((const uint8_t *)"passwd", 6, (const uint8_t *)"salt", 4, 1, a, 64) != BTP_OK) return BTP_ERR_CRYPTO;
  hex("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783", b, 64);
  if (!btp_egal(a, b, 64)) return BTP_ERR_CRYPTO;

  /* AES-256-GCM — NIST (gcmEncryptExtIV256, cas 16 octets) */
  {
    uint8_t cle[32], iv[12], clair[16];
    hex("31bdadd96698c204aa9ce1448ea94ae1fb4a9a0b3c9d773b51bb1822666b8f22", cle, 32);
    hex("0d18e06c7c725ac9e362e1ce", iv, 12);
    hex("2db5168e932556f8089a0622981d017d", clair, 16);
    if (btp_aes_gcm_chiffrer(cle, iv, NULL, 0, clair, 16, c) != BTP_OK) return BTP_ERR_CRYPTO;
    hex("fa4362189661d163fcd6a56d8bf0405ad636ac1bbedd5cc3ee727dc2ab4a9489", d, 32);
    if (!btp_egal(c, d, 32)) return BTP_ERR_CRYPTO;
    if (btp_aes_gcm_dechiffrer(cle, iv, NULL, 0, c, 32, a) != BTP_OK || !btp_egal(a, clair, 16)) return BTP_ERR_CRYPTO;
    c[3] ^= 1; /* une donnée modifiée doit être refusée */
    if (btp_aes_gcm_dechiffrer(cle, iv, NULL, 0, c, 32, a) != BTP_ERR_AUTHENTIFICATION) return BTP_ERR_CRYPTO;
  }

  /* ECDH P-256 — RFC 5903 §8.1 */
  {
    uint8_t i_prive[32], r_pub[65], z[32];
    hex("c88f01f510d9ac3f70a292daa2316de544e9aab8afe84049c62a9c57862d1433", i_prive, 32);
    r_pub[0] = 0x04;
    hex("d12dfb5289c8d4f81208b70270398c342296970a0bccb74c736fc7554494bf63"
        "56fbf3ca366cc23e8157854c13c58d6aac23f046ada30f8353e74f33039872ab", r_pub + 1, 64);
    if (btp_p256_secret(i_prive, r_pub, a) != BTP_OK) return BTP_ERR_CRYPTO;
    hex("d6840f6b42f6edafd13116e0e12565202fef8e9ece7dce03812464d04b9442de", z, 32);
    if (!btp_egal(a, z, 32)) return BTP_ERR_CRYPTO;
    r_pub[64] ^= 1; /* point hors de la courbe : refusé */
    if (btp_p256_secret(i_prive, r_pub, a) != BTP_ERR_CLE) return BTP_ERR_CRYPTO;
  }
  btp_effacer(a, sizeof a);
  btp_effacer(c, sizeof c);
  return BTP_OK;
}
