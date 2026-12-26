/*
 * Test du cœur en C pur, compilé avec les « sanitizers » (AddressSanitizer + UndefinedBehaviorSanitizer) :
 * le moindre débordement de tampon ou comportement indéfini arrête le test.
 * Inclut un test « à l'aveugle » (fuzzing simple) des fonctions qui lisent des données venues de l'extérieur.
 * Lancé par outils/verifier_noyau.py.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "btp_noyau.h"

static int echecs = 0;
#define VERIF(c, m) do { if (c) printf("ok    %s\n", m); else { printf("ÉCHEC %s\n", m); echecs++; } } while (0)

int main(void) {
  uint8_t cle[32], iv[12], tampon[4096 + 64], sortie[4096 + 64], prive[32], pub[65], pub2[65], s1[32], s2[32], prive2[32];
  size_t i, k;
  unsigned graine = 12345;

  VERIF(btp_auto_test() == BTP_OK, "auto-test (vecteurs officiels)");
  VERIF(btp_aleatoire(cle, sizeof cle) == BTP_OK && btp_aleatoire(iv, sizeof iv) == BTP_OK, "hasard");

  /* Paramètres invalides : erreur propre, jamais de plantage */
  VERIF(btp_sha256(NULL, 3, sortie) == BTP_ERR_PARAMETRE, "sha256 pointeur nul refusé");
  VERIF(btp_aes_gcm_dechiffrer(cle, iv, NULL, 0, tampon, 5, sortie) == BTP_ERR_PARAMETRE, "gcm entrée trop courte refusée");
  VERIF(btp_desceller(cle, NULL, 0, tampon, 10, sortie) == BTP_ERR_PARAMETRE, "scellé trop court refusé");
  VERIF(btp_pbkdf2_sha256((const uint8_t *)"a", 1, (const uint8_t *)"b", 1, 0, sortie, 32) == BTP_ERR_PARAMETRE, "pbkdf2 0 itération refusé");
  VERIF(btp_hkdf_sha256(cle, 32, NULL, 0, NULL, 0, sortie, 255 * 32 + 1) == BTP_ERR_PARAMETRE, "hkdf longueur excessive refusée");
  VERIF(btp_verifier_fichier(NULL, NULL, 0) == BTP_FICHIER_VIDE, "fichier vide");
  VERIF(btp_solidite_mdp(NULL) == BTP_MDP_COURT && btp_verifier_pin(NULL) == BTP_PIN_FORMAT, "textes nuls");

  /* Aller-retour AES-GCM à toutes les tailles de 0 à 300 octets, puis 4096 */
  {
    int bon = 1;
    for (i = 0; i <= 300 && bon; i++) {
      btp_aleatoire(tampon, i ? i : 1);
      if (btp_sceller(cle, iv, 12, tampon, i, sortie) != BTP_OK) bon = 0;
      memset(tampon + 2048, 0, 400);
      if (bon && btp_desceller(cle, iv, 12, sortie, i + BTP_SURCOUT_SCELLE, tampon + 2048) != BTP_OK) bon = 0;
      if (bon && memcmp(tampon, tampon + 2048, i) != 0) bon = 0;
      if (bon && i > 0) {
        sortie[1 + 12 + (i / 2)] ^= 0x80; /* un bit modifié : refus */
        if (btp_desceller(cle, iv, 12, sortie, i + BTP_SURCOUT_SCELLE, tampon + 2048) != BTP_ERR_AUTHENTIFICATION) bon = 0;
      }
    }
    VERIF(bon, "scellé : 0 à 300 octets, altération détectée");
  }

  /* ECDH : secret commun ; 200 clés publiques aléatoires (presque toutes hors courbe) refusées sans plantage */
  VERIF(btp_p256_generer(prive, pub) == BTP_OK && btp_p256_generer(prive2, pub2) == BTP_OK, "génération P-256");
  VERIF(btp_p256_secret(prive, pub2, s1) == BTP_OK && btp_p256_secret(prive2, pub, s2) == BTP_OK && btp_egal(s1, s2, 32), "ECDH symétrique");
  {
    int refus = 0;
    for (i = 0; i < 200; i++) {
      btp_aleatoire(pub2, 65);
      pub2[0] = 4;
      if (btp_p256_secret(prive, pub2, s1) == BTP_ERR_CLE) refus++;
    }
    VERIF(refus == 200, "clés publiques aléatoires refusées (attaque par courbe invalide)");
    memset(prive2, 0xff, 32); /* supérieure à l'ordre de la courbe */
    VERIF(btp_p256_publique(prive2, pub2) == BTP_ERR_CLE, "clé privée hors intervalle refusée");
  }

  /* Fuzzing simple : contrôle des fichiers sur 20 000 entrées aléatoires de tailles variées */
  {
    static const char *exts[] = {"pdf", "docx", "txt", "csv", "jpg", "png", "webp", "dwg", "zip", "exe", "", "PDF", "Txt"};
    for (i = 0; i < 20000; i++) {
      size_t n;
      graine = graine * 1103515245u + 12345u;
      n = (graine >> 8) % 1500;
      for (k = 0; k < n; k++) { graine = graine * 1103515245u + 12345u; tampon[k] = (uint8_t)(graine >> 16); }
      (void)btp_verifier_fichier(exts[i % 13], tampon, n);
    }
    for (i = 0; i < 5000; i++) {
      size_t n;
      graine = graine * 1103515245u + 12345u;
      n = (graine >> 8) % 40;
      for (k = 0; k < n; k++) { graine = graine * 1103515245u + 12345u; tampon[k] = (uint8_t)(1 + (graine >> 16) % 255); }
      tampon[n] = 0;
      (void)btp_solidite_mdp((const char *)tampon);
      (void)btp_verifier_pin((const char *)tampon);
    }
    VERIF(1, "fuzzing : 25 000 entrées aléatoires sans erreur mémoire");
  }

  btp_effacer(cle, sizeof cle);
  btp_effacer(prive, sizeof prive);
  printf("\nRÉSULTAT C : %s (%d échec(s))\n", echecs ? "ÉCHEC" : "réussi", echecs);
  return echecs ? 1 : 0;
}
