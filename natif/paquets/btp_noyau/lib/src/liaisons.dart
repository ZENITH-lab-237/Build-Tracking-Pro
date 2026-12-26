// Liaisons FFI vers le cœur C (src/btp_noyau.h). Écrites à la main : une ligne par fonction C.
// La bibliothèque est fournie par hook/build.dart (« native assets ») sous ce même identifiant.
@DefaultAsset('package:btp_noyau/src/liaisons.dart')
library;

import 'dart:ffi';

@Native<Pointer<Char> Function()>(symbol: 'btp_version', isLeaf: true)
external Pointer<Char> btpVersion();

@Native<Int32 Function()>(symbol: 'btp_auto_test')
external int btpAutoTest();

@Native<Int32 Function(Pointer<Uint8>, Size)>(symbol: 'btp_aleatoire')
external int btpAleatoire(Pointer<Uint8> sortie, int n);

@Native<Void Function(Pointer<Void>, Size)>(symbol: 'btp_effacer', isLeaf: true)
external void btpEffacer(Pointer<Void> p, int n);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Size)>(symbol: 'btp_egal', isLeaf: true)
external int btpEgal(Pointer<Uint8> a, Pointer<Uint8> b, int n);

@Native<Int32 Function(Pointer<Uint8>, Size, Pointer<Uint8>)>(symbol: 'btp_sha256')
external int btpSha256(Pointer<Uint8> donnees, int n, Pointer<Uint8> sortie);

@Native<Int32 Function(Pointer<Uint8>, Size, Pointer<Uint8>, Size, Uint32, Pointer<Uint8>, Size)>(symbol: 'btp_pbkdf2_sha256')
external int btpPbkdf2Sha256(Pointer<Uint8> mdp, int nMdp, Pointer<Uint8> sel, int nSel, int iterations, Pointer<Uint8> sortie, int nSortie);

@Native<Int32 Function(Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>, Size)>(symbol: 'btp_hkdf_sha256')
external int btpHkdfSha256(Pointer<Uint8> secret, int nSecret, Pointer<Uint8> sel, int nSel, Pointer<Uint8> info, int nInfo, Pointer<Uint8> sortie, int nSortie);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>)>(symbol: 'btp_aes_gcm_chiffrer')
external int btpAesGcmChiffrer(Pointer<Uint8> cle, Pointer<Uint8> iv, Pointer<Uint8> aad, int nAad, Pointer<Uint8> clair, int n, Pointer<Uint8> sortie);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>)>(symbol: 'btp_aes_gcm_dechiffrer')
external int btpAesGcmDechiffrer(Pointer<Uint8> cle, Pointer<Uint8> iv, Pointer<Uint8> aad, int nAad, Pointer<Uint8> entree, int n, Pointer<Uint8> sortie);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>)>(symbol: 'btp_sceller')
external int btpSceller(Pointer<Uint8> cle, Pointer<Uint8> aad, int nAad, Pointer<Uint8> clair, int n, Pointer<Uint8> sortie);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Size, Pointer<Uint8>, Size, Pointer<Uint8>)>(symbol: 'btp_desceller')
external int btpDesceller(Pointer<Uint8> cle, Pointer<Uint8> aad, int nAad, Pointer<Uint8> entree, int n, Pointer<Uint8> sortie);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>)>(symbol: 'btp_p256_generer')
external int btpP256Generer(Pointer<Uint8> prive, Pointer<Uint8> publique);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>)>(symbol: 'btp_p256_publique')
external int btpP256Publique(Pointer<Uint8> prive, Pointer<Uint8> publique);

@Native<Int32 Function(Pointer<Uint8>, Pointer<Uint8>, Pointer<Uint8>)>(symbol: 'btp_p256_secret')
external int btpP256Secret(Pointer<Uint8> prive, Pointer<Uint8> publiqueAutre, Pointer<Uint8> secret);

@Native<Int32 Function(Pointer<Char>, Pointer<Uint8>, Size)>(symbol: 'btp_verifier_fichier', isLeaf: true)
external int btpVerifierFichier(Pointer<Char> extension, Pointer<Uint8> debut, int n);

@Native<Int32 Function(Pointer<Char>)>(symbol: 'btp_solidite_mdp', isLeaf: true)
external int btpSoliditeMdp(Pointer<Char> mdp);

@Native<Int32 Function(Pointer<Char>)>(symbol: 'btp_verifier_pin', isLeaf: true)
external int btpVerifierPin(Pointer<Char> pin);
