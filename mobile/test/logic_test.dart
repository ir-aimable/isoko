import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:isoko_pos/logic/cart.dart';
import 'package:isoko_pos/logic/credit.dart';
import 'package:isoko_pos/logic/money.dart';
import 'package:isoko_pos/logic/phone.dart';
import 'package:isoko_pos/logic/pin.dart';
import 'package:isoko_pos/logic/recovery.dart';

void main() {
  group('money', () {
    test('tax is rounded half-up to a whole franc, exactly like the server', () {
      expect(taxFor(15000, 1800), 2700);
      expect(taxFor(2525, 1800), 455); // 454.5 -> 455 (server test uses the same case)
      expect(taxFor(2524, 1800), 454); // 454.32
      expect(taxFor(999, 0), 0);
    });

    test('format and parse amounts', () {
      expect(formatMoney(1234567), 'RWF 1,234,567');
      expect(formatMoney(-500, ''), '-500');
      expect(formatMoney(0), 'RWF 0');
      expect(parseAmount('12,500'), 12500);
      expect(parseAmount(' 7 500 '), 7500);
      expect(parseAmount('12.5'), isNull);
      expect(parseAmount('abc'), isNull);
    });

    test('percentages are stored as basis points', () {
      expect(parsePercent('18'), 1800);
      expect(parsePercent('18.5'), 1850);
      expect(parsePercent('0,25'), 25);
      expect(parsePercent('101'), isNull);
      expect(formatPercent(1850), '18.5');
      expect(formatPercent(1825), '18.25');
      expect(formatPercent(1800), '18');
    });
  });

  group('credit rule', () {
    test('a sale that reaches the limit exactly is allowed', () {
      final d = approveCreditSale(balance: 15000, creditLimit: 20000, saleAmount: 5000);
      expect(d.approved, isTrue);
      expect(d.newBalance, 20000);
    });

    test('a sale one franc over the limit is blocked', () {
      final d = approveCreditSale(balance: 15000, creditLimit: 20000, saleAmount: 5001);
      expect(d.approved, isFalse);
      expect(d.shortBy, 1);
      expect(d.available, 5000);
    });

    test('a customer already over the limit (limit lowered) cannot buy more', () {
      final d = approveCreditSale(balance: 30000, creditLimit: 20000, saleAmount: 1);
      expect(d.approved, isFalse);
      expect(d.available, 0);
    });

    test('a zero limit means no credit at all', () {
      expect(approveCreditSale(balance: 0, creditLimit: 0, saleAmount: 1).approved, isFalse);
    });

    test('usage is clamped to 0..1', () {
      expect(creditUsage(5000, 20000), 0.25);
      expect(creditUsage(50000, 20000), 1);
      expect(creditUsage(0, 0), 0);
    });
  });

  test('cart totals', () {
    final lines = [
      CartLine(productId: 'a', name: 'Rice', unitPrice: 7500, quantity: 2, stock: 10),
      CartLine(productId: 'b', name: 'Soap', unitPrice: 1200, quantity: 3, stock: 10),
    ];
    final t = computeTotals(lines, 1800);
    expect(t.itemCount, 5);
    expect(t.subtotal, 18600);
    expect(t.tax, 3348);
    expect(t.total, 21948);
  });

  group('phone numbers (shared/phone_cases.json, same cases as the server)', () {
    final cases = jsonDecode(File('../shared/phone_cases.json').readAsStringSync()) as Map<String, dynamic>;
    test('valid spellings', () {
      for (final c in (cases['valid'] as List).cast<List<dynamic>>()) {
        expect(normalizePhone(c[0] as String), c[1], reason: c[0] as String);
      }
    });
    test('invalid numbers', () {
      for (final c in (cases['invalid'] as List).cast<String>()) {
        expect(normalizePhone(c), isNull, reason: c);
      }
    });
    test('display format', () {
      expect(formatPhone('+250788123456'), '0788 123 456');
      expect(formatPhone('+254712345678'), '+254712345678');
    });
  });

  group('recovery codes', () {
    test('format, normalise and validate', () {
      final code = generateRecoveryCode(Random(1));
      expect(code, matches(RegExp(r'^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$')));
      expect(isCompleteRecoveryCode(code.toLowerCase().replaceAll('-', ' ')), isTrue);
      expect(isCompleteRecoveryCode('ABCD-EFGH-IJK'), isFalse);
      expect(isCompleteRecoveryCode('ABCD-EFGH-IJK0'), isFalse); // 0 is not in the alphabet
      expect(formatRecoveryCode('abcdefgh2345'), 'ABCD-EFGH-2345');
    });
  });

  test('weak PINs are refused', () {
    for (final p in ['1111', '1234', '9876', '0123']) {
      expect(isWeakPin(p), isTrue, reason: p);
    }
    for (final p in ['2580', '1357', '4096']) {
      expect(isWeakPin(p), isFalse, reason: p);
    }
    expect(isValidPin('12a4'), isFalse);
  });
}
