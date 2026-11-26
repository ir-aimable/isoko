import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:shared_preferences/shared_preferences.dart';

import 'i18n/i18n.dart';

/// Phone-level preferences that survive logout (kept outside the shop database).
class AppSettings {
  AppSettings(this._prefs);

  final SharedPreferences _prefs;

  /// Sync server. Set at build time with --dart-define=API_URL=https://…
  /// The default reaches a server on the development computer: from the Android
  /// emulator (10.0.2.2) or, in a browser, on this computer (localhost).
  static const _fromBuild = String.fromEnvironment('API_URL');
  static String get defaultApiUrl => _fromBuild.isNotEmpty ? _fromBuild : (kIsWeb ? 'http://localhost:4000' : 'http://10.0.2.2:4000');

  String get apiUrl => _prefs.getString('api_url') ?? defaultApiUrl;
  Future<void> setApiUrl(String url) => _prefs.setString('api_url', url.trim());

  /// Null until the person picks one (then the phone's language is used, if supported).
  AppLanguage? get language => AppLanguage.fromCode(_prefs.getString('language'));
  Future<void> setLanguage(AppLanguage l) => _prefs.setString('language', l.name);
}
