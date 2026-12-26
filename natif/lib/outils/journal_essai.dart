/// Journal de l'essai automatique de l'installateur (windows/installateur/essayer.ps1).
///
/// L'application lancée avec `--journal-essai=C:\chemin\fichier.txt` y écrit les étapes de son démarrage :
/// « services » (cœur C et coffre ouverts), l'état de la session (choixEntreprise, connexion…) ou
/// « refuse : … ». Sans cette option, rien n'est écrit. Aucune donnée de l'entreprise n'y figure.
library;

import 'dart:io';

class JournalEssai {
  JournalEssai._(this._fichier);
  final File _fichier;
  String? _dernier;

  static const _option = '--journal-essai=';

  static JournalEssai? depuis(List<String> arguments) {
    for (final a in arguments) {
      if (a.startsWith(_option) && a.length > _option.length) return JournalEssai._(File(a.substring(_option.length)));
    }
    return null;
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
