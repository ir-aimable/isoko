import 'dart:convert';

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter/widgets.dart';

// Texts live in assets/i18n/{en,fr,rw,sw}.json, keyed like "checkout.title".
// Plurals: "x_one" / "x_other", used as t('x', {'count': n}).
// {{name}} is filled in from the arguments. test/i18n_test.dart checks that every
// language has every key and slot, and that every key used in lib/ exists.

enum AppLanguage {
  en('English'),
  fr('Français'),
  rw('Ikinyarwanda'),
  sw('Kiswahili');

  const AppLanguage(this.label);
  final String label;

  static AppLanguage? fromCode(String? code) {
    for (final l in values) {
      if (l.name == code) return l;
    }
    return null;
  }
}

class I18n extends ChangeNotifier {
  I18n._(this._dicts, this._lang);

  final Map<AppLanguage, Map<String, dynamic>> _dicts;
  AppLanguage _lang;

  /// The instance used by code that has no BuildContext (receipts, sync messages).
  static I18n? _current;
  static I18n get current => _current ?? (throw StateError('I18n.load() has not run'));

  static Future<I18n> load({AppLanguage initial = AppLanguage.en}) async {
    final dicts = <AppLanguage, Map<String, dynamic>>{};
    for (final l in AppLanguage.values) {
      dicts[l] = jsonDecode(await rootBundle.loadString('assets/i18n/${l.name}.json')) as Map<String, dynamic>;
    }
    return _current = I18n._(dicts, initial);
  }

  /// For tests that build dictionaries directly.
  static I18n fromMaps(Map<AppLanguage, Map<String, dynamic>> dicts, [AppLanguage lang = AppLanguage.en]) =>
      _current = I18n._(dicts, lang);

  AppLanguage get language => _lang;

  set language(AppLanguage value) {
    if (value == _lang) return;
    _lang = value;
    notifyListeners();
  }

  Map<String, dynamic> dictionary(AppLanguage l) => _dicts[l]!;

  static String? _lookup(Map<String, dynamic> dict, String key) {
    Object? node = dict;
    for (final part in key.split('.')) {
      if (node is Map<String, dynamic>) {
        node = node[part];
      } else {
        return null;
      }
    }
    return node is String ? node : null;
  }

  String t(String key, [Map<String, Object?> args = const {}]) {
    final dict = _dicts[_lang]!;
    final en = _dicts[AppLanguage.en]!;
    String? text;
    final count = args['count'];
    if (count is int) {
      final form = count == 1 ? 'one' : 'other';
      text = _lookup(dict, '${key}_$form') ?? _lookup(en, '${key}_$form');
    }
    text ??= _lookup(dict, key) ?? _lookup(en, key) ?? key;
    if (args.isEmpty) return text;
    return text.replaceAllMapped(RegExp(r'\{\{(\w+)\}\}'), (m) {
      final v = args[m.group(1)];
      return v == null ? m.group(0)! : '$v';
    });
  }
}

/// Translate without a BuildContext.
String tr(String key, [Map<String, Object?> args = const {}]) => I18n.current.t(key, args);
