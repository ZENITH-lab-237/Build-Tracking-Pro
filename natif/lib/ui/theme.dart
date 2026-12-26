/// Charte graphique de Build Tracking Pro (mêmes couleurs et même police que l'application web).
///
/// VOIX    : outil de travail calme et précis, comme un bon plan d'exécution.
/// IDÉE    : un carnet de chantier numérique : surfaces nettes, filets fins, une couleur de sécurité (orange).
/// RÈGLE   : un état a toujours une icône ET un mot (jamais seulement une couleur).
/// MOUVEMENT : animations courtes (150 à 450 ms), qui guident le regard sans faire attendre ;
///             réduites automatiquement si le téléphone le demande (accessibilité).
library;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

/// Couleurs de la marque
abstract final class Marque {
  static const encre = Color(0xFF0F1B2D);
  static const encreClaire = Color(0xFF1B2D49);
  static const accent = Color(0xFFE8590C);
  static const accentVif = Color(0xFFFF7A33);
}

/// Couleurs « métier » (états) ajoutées au thème : ok, attention, critique, info
@immutable
class CouleursBtp extends ThemeExtension<CouleursBtp> {
  const CouleursBtp({
    required this.fond, required this.surface, required this.surface2, required this.texte, required this.texteDoux,
    required this.filet, required this.filetFort, required this.piste,
    required this.ok, required this.okFond, required this.attention, required this.attentionFond, required this.attentionJauge,
    required this.critique, required this.critiqueFond, required this.critiqueJauge, required this.info, required this.infoFond,
    required this.neutreJauge, required this.accentDoux,
  });

  final Color fond, surface, surface2, texte, texteDoux, filet, filetFort, piste;
  final Color ok, okFond, attention, attentionFond, attentionJauge, critique, critiqueFond, critiqueJauge, info, infoFond;
  final Color neutreJauge, accentDoux;

  static const clair = CouleursBtp(
    fond: Color(0xFFF3F4F6), surface: Color(0xFFFFFFFF), surface2: Color(0xFFF7F8FA), texte: Color(0xFF141A23),
    texteDoux: Color(0xFF5B6574), filet: Color(0xFFE3E6EB), filetFort: Color(0xFFCFD4DC), piste: Color(0xFFE8EBF0),
    ok: Color(0xFF0B7A2A), okFond: Color(0xFFE6F4EA), attention: Color(0xFF8A5300), attentionFond: Color(0xFFFFF2D9),
    attentionJauge: Color(0xFFF0A51A), critique: Color(0xFFB42318), critiqueFond: Color(0xFFFDECEB), critiqueJauge: Color(0xFFDC3C3D),
    info: Color(0xFF1D5FB4), infoFond: Color(0xFFE7F0FC), neutreJauge: Color(0xFF3D5A80), accentDoux: Color(0xFFFDEBE1),
  );

  static const sombre = CouleursBtp(
    fond: Color(0xFF0B1220), surface: Color(0xFF121C2D), surface2: Color(0xFF18243A), texte: Color(0xFFE6EAF1),
    texteDoux: Color(0xFF9AA6B8), filet: Color(0xFF243149), filetFort: Color(0xFF33425E), piste: Color(0xFF223049),
    ok: Color(0xFF4CC56D), okFond: Color(0xFF10301C), attention: Color(0xFFF2B54A), attentionFond: Color(0xFF3A2A0B),
    attentionJauge: Color(0xFFF2B54A), critique: Color(0xFFFF8A80), critiqueFond: Color(0xFF3B1513), critiqueJauge: Color(0xFFFF6B5F),
    info: Color(0xFF7FB2FF), infoFond: Color(0xFF13284A), neutreJauge: Color(0xFF7D9CC4), accentDoux: Color(0xFF3A2112),
  );

  @override
  CouleursBtp copyWith() => this;

  @override
  CouleursBtp lerp(ThemeExtension<CouleursBtp>? autre, double t) {
    if (autre is! CouleursBtp) return this;
    Color l(Color a, Color b) => Color.lerp(a, b, t)!;
    return CouleursBtp(
      fond: l(fond, autre.fond), surface: l(surface, autre.surface), surface2: l(surface2, autre.surface2), texte: l(texte, autre.texte),
      texteDoux: l(texteDoux, autre.texteDoux), filet: l(filet, autre.filet), filetFort: l(filetFort, autre.filetFort), piste: l(piste, autre.piste),
      ok: l(ok, autre.ok), okFond: l(okFond, autre.okFond), attention: l(attention, autre.attention), attentionFond: l(attentionFond, autre.attentionFond),
      attentionJauge: l(attentionJauge, autre.attentionJauge), critique: l(critique, autre.critique), critiqueFond: l(critiqueFond, autre.critiqueFond),
      critiqueJauge: l(critiqueJauge, autre.critiqueJauge), info: l(info, autre.info), infoFond: l(infoFond, autre.infoFond),
      neutreJauge: l(neutreJauge, autre.neutreJauge), accentDoux: l(accentDoux, autre.accentDoux),
    );
  }
}

/// Raccourci : `context.c.ok`, `context.c.texteDoux`...
extension ContexteBtp on BuildContext {
  CouleursBtp get c => Theme.of(this).extension<CouleursBtp>()!;
  TextTheme get t => Theme.of(this).textTheme;
  bool get large => MediaQuery.sizeOf(this).width >= 900;
  bool get animationsReduites => MediaQuery.of(this).disableAnimations;
}

/// Durées et courbes des animations (une seule source : tout bouge de la même façon)
abstract final class Mouvement {
  static const rapide = Duration(milliseconds: 160);
  static const normal = Duration(milliseconds: 280);
  static const lent = Duration(milliseconds: 450);
  static const entree = Curves.easeOutCubic;
  static const ressort = Curves.easeOutBack;
  static const sortie = Curves.easeInCubic;
}

/// Rayons et espacements
abstract final class Mesures {
  static const rayon = 16.0;
  static const rayonPetit = 10.0;
  static const marge = 16.0;
}

ThemeData construireTheme(Brightness luminosite, {Color accent = Marque.accent}) {
  final sombre = luminosite == Brightness.dark;
  final c = sombre ? CouleursBtp.sombre : CouleursBtp.clair;
  final schema = ColorScheme(
    brightness: luminosite,
    primary: sombre ? Color.lerp(accent, Colors.white, .12)! : accent,
    onPrimary: Colors.white,
    primaryContainer: c.accentDoux,
    onPrimaryContainer: sombre ? const Color(0xFFFFD7C2) : const Color(0xFF7A2C00),
    secondary: sombre ? const Color(0xFF9DB4D6) : Marque.encre,
    onSecondary: sombre ? Marque.encre : Colors.white,
    secondaryContainer: sombre ? const Color(0xFF1F3150) : const Color(0xFFE3E9F3),
    onSecondaryContainer: sombre ? const Color(0xFFD6E2F5) : Marque.encre,
    tertiary: c.info,
    onTertiary: Colors.white,
    error: c.critique,
    onError: Colors.white,
    errorContainer: c.critiqueFond,
    onErrorContainer: c.critique,
    surface: c.surface,
    onSurface: c.texte,
    onSurfaceVariant: c.texteDoux,
    surfaceContainerLowest: c.fond,
    surfaceContainerLow: c.surface2,
    surfaceContainer: c.surface,
    surfaceContainerHigh: c.surface2,
    surfaceContainerHighest: c.piste,
    outline: c.filetFort,
    outlineVariant: c.filet,
    shadow: Marque.encre,
    scrim: Marque.encre,
    inverseSurface: sombre ? const Color(0xFFE6EAF1) : Marque.encre,
    onInverseSurface: sombre ? Marque.encre : Colors.white,
    inversePrimary: Marque.accentVif,
  );

  final base = ThemeData(useMaterial3: true, colorScheme: schema, fontFamily: 'Inter', brightness: luminosite);
  final texte = base.textTheme.apply(bodyColor: c.texte, displayColor: c.texte).copyWith(
        displaySmall: base.textTheme.displaySmall?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -1, color: c.texte),
        headlineMedium: base.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -.6, color: c.texte),
        headlineSmall: base.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -.4, color: c.texte),
        titleLarge: base.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -.3, color: c.texte),
        titleMedium: base.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600, color: c.texte),
        titleSmall: base.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w600, color: c.texte),
        bodyMedium: base.textTheme.bodyMedium?.copyWith(height: 1.45, color: c.texte),
        bodySmall: base.textTheme.bodySmall?.copyWith(color: c.texteDoux, height: 1.4),
        labelLarge: base.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w600),
      );
  final bordure = OutlineInputBorder(borderRadius: BorderRadius.circular(Mesures.rayonPetit), borderSide: BorderSide(color: c.filetFort));

  return base.copyWith(
    extensions: [c],
    scaffoldBackgroundColor: c.fond,
    textTheme: texte,
    splashFactory: InkSparkle.splashFactory,
    visualDensity: VisualDensity.standard,
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.windows: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.linux: FadeForwardsPageTransitionsBuilder(),
    }),
    appBarTheme: AppBarTheme(
      backgroundColor: c.fond,
      foregroundColor: c.texte,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: texte.titleLarge,
      systemOverlayStyle: sombre ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
    ),
    cardTheme: CardThemeData(
      color: c.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Mesures.rayon), side: BorderSide(color: c.filet)),
      clipBehavior: Clip.antiAlias,
    ),
    dividerTheme: DividerThemeData(color: c.filet, thickness: 1, space: 1),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: c.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: bordure,
      enabledBorder: bordure,
      focusedBorder: bordure.copyWith(borderSide: BorderSide(color: schema.primary, width: 2)),
      errorBorder: bordure.copyWith(borderSide: BorderSide(color: c.critique)),
      labelStyle: TextStyle(color: c.texteDoux),
      floatingLabelStyle: TextStyle(color: schema.primary, fontWeight: FontWeight.w600),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 50),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w700, fontSize: 15.5),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(64, 50),
        foregroundColor: c.texte,
        side: BorderSide(color: c.filetFort),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600, fontSize: 15),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(textStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600)),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: c.surface,
      selectedColor: c.accentDoux,
      side: BorderSide(color: c.filet),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
      labelStyle: TextStyle(fontFamily: 'Inter', color: c.texte, fontWeight: FontWeight.w500),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: c.surface,
      indicatorColor: c.accentDoux,
      elevation: 0,
      height: 68,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
            fontFamily: 'Inter', fontSize: 11.5,
            fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
            color: s.contains(WidgetState.selected) ? schema.primary : c.texteDoux)),
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(color: s.contains(WidgetState.selected) ? schema.primary : c.texteDoux)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: sombre ? const Color(0xFFE6EAF1) : Marque.encre,
      contentTextStyle: TextStyle(fontFamily: 'Inter', color: sombre ? Marque.encre : Colors.white, fontWeight: FontWeight.w500),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: c.surface,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    ),
    dialogTheme: DialogThemeData(backgroundColor: c.surface, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20))),
    tabBarTheme: TabBarThemeData(
      labelColor: schema.primary,
      unselectedLabelColor: c.texteDoux,
      indicatorColor: schema.primary,
      dividerColor: c.filet,
      labelStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w700),
      unselectedLabelStyle: const TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w500),
    ),
    listTileTheme: ListTileThemeData(iconColor: c.texteDoux, titleTextStyle: texte.titleSmall, subtitleTextStyle: texte.bodySmall),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: schema.primary, linearTrackColor: c.piste),
  );
}
