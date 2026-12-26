// Compilation du cœur C à chaque construction de l'application (Android, Windows, Linux, tests).
// Le compilateur de la plateforme est choisi automatiquement (clang du NDK pour Android, MSVC pour Windows).
import 'package:code_assets/code_assets.dart';
import 'package:hooks/hooks.dart';
import 'package:logging/logging.dart';
import 'package:native_toolchain_c/native_toolchain_c.dart';

/// Fichiers de Mbed TLS utilisés (sous-ensemble : voir third_party/mbedtls/LISEZMOI.md)
const _mbedtls = [
  'aes', 'aesce', 'aesni', 'bignum', 'bignum_core', 'cipher', 'cipher_wrap', 'constant_time', 'ctr_drbg',
  'ecp', 'ecp_curves', 'entropy', 'entropy_poll', 'gcm', 'hkdf', 'md', 'pkcs5', 'platform_util', 'sha256',
];

void main(List<String> args) async {
  await build(args, (input, output) async {
    if (!input.config.buildCodeAssets) return;
    final windows = input.config.code.targetOS == OS.windows;
    final cbuilder = CBuilder.library(
      name: 'btp_noyau',
      assetName: 'src/liaisons.dart',
      sources: [
        'src/btp_noyau.c',
        for (final f in _mbedtls) 'third_party/mbedtls/library/$f.c',
      ],
      includes: ['src', 'src/config', 'third_party/mbedtls/include', 'third_party/mbedtls/library'],
      std: 'c99',
      optimizationLevel: OptimizationLevel.o2,
      // Windows : générateur de hasard du système (BCryptGenRandom)
      libraries: windows ? ['bcrypt'] : const [],
      flags: windows ? const [] : const ['-fvisibility=hidden', '-fstack-protector-strong', '-D_FORTIFY_SOURCE=2'],
    );
    await cbuilder.run(
      input: input,
      output: output,
      logger: Logger('')
        ..level = Level.WARNING
        ..onRecord.listen((r) => print(r.message)),
    );
  });
}
