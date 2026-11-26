import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:isoko_pos/i18n/i18n.dart';

Map<String, String> _flatten(Map<String, dynamic> m, [String prefix = '']) => {
      for (final e in m.entries)
        ...(e.value is Map<String, dynamic> ? _flatten(e.value as Map<String, dynamic>, '$prefix${e.key}.') : {'$prefix${e.key}': e.value as String}),
    };

Set<String> _slots(String s) => RegExp(r'\{\{(\w+)\}\}').allMatches(s).map((m) => m.group(1)!).toSet();

void main() {
  final dicts = {
    for (final l in AppLanguage.values) l: _flatten(jsonDecode(File('assets/i18n/${l.name}.json').readAsStringSync()) as Map<String, dynamic>),
  };
  final en = dicts[AppLanguage.en]!;

  for (final l in AppLanguage.values.where((l) => l != AppLanguage.en)) {
    test('${l.label} has every English key and the same {{slots}}', () {
      final d = dicts[l]!;
      expect(en.keys.toSet().difference(d.keys.toSet()), isEmpty, reason: 'missing in ${l.name}');
      expect(d.keys.toSet().difference(en.keys.toSet()), isEmpty, reason: 'extra in ${l.name}');
      for (final k in en.keys) {
        expect(_slots(d[k]!), _slots(en[k]!), reason: '${l.name}: $k');
        expect(d[k]!.trim(), isNotEmpty, reason: '${l.name}: $k');
      }
    });
  }

  test('every key written in lib/ exists in the English dictionary', () {
    final keyLike = RegExp(r"""\b(?:t|tr)\(\s*'([a-zA-Z0-9_.]+)'""");
    final ternary = RegExp(r"""\?\s*'([a-z]+\.[a-zA-Z0-9_.]+)'\s*:\s*'([a-z]+\.[a-zA-Z0-9_.]+)'""");
    final missing = <String>{};
    bool known(String k) => en.containsKey(k) || (en.containsKey('${k}_one') && en.containsKey('${k}_other'));
    for (final f in Directory('lib').listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart'))) {
      final src = f.readAsStringSync();
      for (final m in keyLike.allMatches(src)) {
        if (m.group(1)!.contains('.') && !known(m.group(1)!)) missing.add('${f.path}: ${m.group(1)}');
      }
      for (final m in ternary.allMatches(src)) {
        for (final k in [m.group(1)!, m.group(2)!]) {
          if (!known(k)) missing.add('${f.path}: $k');
        }
      }
    }
    expect(missing, isEmpty);
  });

  test('keys built at run time exist', () {
    for (final k in [
      for (final m in ['cash', 'momo', 'credit']) 'payment.$m',
      for (final t in ['shops', 'users', 'products', 'customers', 'stock_adjustments', 'sales', 'repayments']) 'issues.table.$t',
      for (final c in ['CREDIT_LIMIT_EXCEEDED', 'FORBIDDEN', 'MISSING_PARENT', 'PHONE_TAKEN', 'VALIDATION', 'OWNER_PROTECTED']) 'issues.code.$c',
    ]) {
      expect(en.containsKey(k), isTrue, reason: k);
    }
  });

  test('plurals and slots are filled in', () {
    final i18n = I18n.fromMaps({for (final l in AppLanguage.values) l: jsonDecode(File('assets/i18n/${l.name}.json').readAsStringSync()) as Map<String, dynamic>});
    expect(i18n.t('home.salesCount', {'count': 1}), '1 sale');
    expect(i18n.t('home.salesCount', {'count': 3}), '3 sales');
    i18n.language = AppLanguage.fr;
    expect(i18n.t('checkout.title'), isNot('Checkout'));
    expect(i18n.t('no.such.key'), 'no.such.key');
  });
}
