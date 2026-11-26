import 'package:material_ui/material_ui.dart';

import 'data/models.dart';

// One place for colour and shape so every screen looks like the same app.

class Brand {
  static const primary = Color(0xFF0B6E4F);
  static const primarySoft = Color(0xFFE3F2EC);
  static const ink = Color(0xFF0F1B2D);
  static const muted = Color(0xFF6B7789);
  static const border = Color(0xFFE3E7ED);
  static const background = Color(0xFFF4F6F8);
  static const danger = Color(0xFFC62828);
  static const dangerSoft = Color(0xFFFDECEC);
  static const warning = Color(0xFFB45309);
  static const warningSoft = Color(0xFFFEF3E2);
  static const info = Color(0xFF2F5BEA);
  static const infoSoft = Color(0xFFE9EEFE);
  static const success = Color(0xFF15803D);
  static const successSoft = Color(0xFFE8F7EE);
}

({Color color, Color soft, IconData icon}) paymentStyle(PaymentMethod m) => switch (m) {
      PaymentMethod.cash => (color: Brand.success, soft: Brand.successSoft, icon: Icons.payments_outlined),
      PaymentMethod.momo => (color: Brand.info, soft: Brand.infoSoft, icon: Icons.phone_android),
      PaymentMethod.credit => (color: Brand.warning, soft: Brand.warningSoft, icon: Icons.schedule),
    };

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: Brand.primary, primary: Brand.primary, surface: Colors.white, error: Brand.danger);
  final rounded = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.background,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.background,
      foregroundColor: Brand.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Brand.ink),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: Brand.border)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Brand.border)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Brand.border)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Brand.primary, width: 2)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), shape: rounded, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), shape: rounded, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      indicatorColor: Brand.primarySoft,
      labelTextStyle: WidgetStateProperty.all(const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
    ),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
  );
}
