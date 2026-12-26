/// Journal de l'essai automatique de l'installateur (windows/installateur/essayer.ps1).
///
/// L'application lancée avec `--journal-essai=C:\chemin\fichier.txt` y écrit les étapes de son démarrage :
/// « services » (cœur C et coffre ouverts), l'état de la session (choixEntreprise, connexion…) ou
/// « refuse : … ». Avec `--essai-code=DEMO` en plus, elle ouvre cette entreprise comme si le code était saisi.
/// Sans ces options, rien n'est écrit. Aucune donnée de l'entreprise n'y figure.
library;

import 'dart:io';

class JournalEssai {
  JournalEssai._(this._fichier, this.code);
  final File _fichier;

  /// Code entreprise à ouvrir pendant l'essai (option --essai-code)
  final String? code;
  String? _dernier;

  static String? _valeur(List<String> arguments, String option) =>
      arguments.where((a) => a.startsWith(option) && a.length > option.length).firstOrNull?.substring(option.length);

  static JournalEssai? depuis(List<String> arguments) {
    final fichier = _valeur(arguments, '--journal-essai=');
    return fichier == null ? null : JournalEssai._(File(fichier), _valeur(arguments, '--essai-code='));
  }

  void noter(String etape) {
    if (etape == _dernier) return;
    _dernier = etape;
    try {
      _fichier.writeAsStringSync('$etape\n', mode: FileMode.append, flush: true);
    } on FileSystemException {
      // L'essai verra que l'étape manque
    }
  }
}
