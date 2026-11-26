// The whole app driven through its UI, offline, on a real SQLite engine:
// register → recovery code → product → customer → a credit sale over the limit
// is blocked → a sale at the limit completes → receipt → repayment → lock/unlock.
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:isoko_pos/app.dart';
import 'package:isoko_pos/data/repository.dart';
import 'package:isoko_pos/settings.dart';
import 'package:isoko_pos/state/cart.dart';
import 'package:isoko_pos/state/session.dart';
import 'package:isoko_pos/sync/api_client.dart';
import 'package:isoko_pos/sync/sync_engine.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'helpers.dart';

/// No internet: every request fails like a phone in airplane mode.
final offline = MockClient((_) async => throw const SocketException('offline'));

Future<AppServices> offlineServices() async {
  SharedPreferences.setMockInitialValues({});
  final repo = await openTestRepo();
  final sync = SyncEngine(repo: repo, api: ApiClient(baseUrl: 'http://offline.test', client: offline), debounce: const Duration(milliseconds: 1));
  final session = Session(repo: repo, sync: sync);
  await session.init();
  return AppServices(settings: AppSettings(await SharedPreferences.getInstance()), i18n: loadI18n(), repo: repo, sync: sync, session: session, cart: Cart());
}

Future<void> enterPin(WidgetTester tester, String pin) async {
  for (final d in pin.split('')) {
    await tester.tap(find.byKey(ValueKey('pin-$d')).last);
    await tester.pump();
  }
  await tester.pumpAndSettle();
}

Future<void> tapText(WidgetTester tester, String text) async {
  await tester.ensureVisible(find.text(text).last);
  await tester.tap(find.text(text).last);
  await tester.pumpAndSettle();
}

/// Lets a toast disappear so it does not cover buttons.
Future<void> waitForToast(WidgetTester tester) async {
  await tester.pump(const Duration(seconds: 3));
  await tester.pumpAndSettle();
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.ensureVisible(find.byKey(ValueKey(key)));
  await tester.tap(find.byKey(ValueKey(key)));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('register, sell, block over-limit credit, repay, lock', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);

    final s = await offlineServices();
    final Repository repo = s.repo;
    await tester.pumpWidget(IsokoApp(services: s));
    await tester.pumpAndSettle();

    // ── Register ──
    expect(find.text('Isoko POS'), findsOneWidget);
    await tapText(tester, 'Register my shop');
    await tester.enterText(find.byKey(const ValueKey('reg-shop')), 'Mama Grace Groceries');
    await tester.enterText(find.byKey(const ValueKey('reg-owner')), 'Grace Uwase');
    await tester.enterText(find.byKey(const ValueKey('reg-phone')), '0788 123 456');
    await tapKey(tester, 'reg-next');
    await enterPin(tester, '1234');
    expect(find.text('That PIN is too easy to guess. Pick another.'), findsOneWidget);
    await enterPin(tester, '2580');
    await enterPin(tester, '2580');

    // ── Recovery code must be acknowledged ──
    expect(find.byKey(const ValueKey('recovery-code')), findsOneWidget);
    await tapKey(tester, 'recovery-confirm');
    await tapText(tester, 'Continue');
    expect(find.text('Mama Grace Groceries'), findsWidgets);
    expect((await repo.getShop())!.phone, '+250788123456');

    // ── Add a product (10 in stock at 5,000) ──
    await tapText(tester, 'Products');
    await tapKey(tester, 'add-product');
    await tester.enterText(find.byKey(const ValueKey('product-name')), 'Rice 5kg');
    await tester.enterText(find.byKey(const ValueKey('product-price')), '5000');
    await tester.enterText(find.byKey(const ValueKey('product-stock')), '10');
    await tapKey(tester, 'product-save');
    expect(find.text('Rice 5kg'), findsOneWidget);
    await waitForToast(tester);

    // ── Add a credit customer with a 20,000 limit ──
    await tapText(tester, 'Customers');
    await tapKey(tester, 'add-customer');
    await tester.enterText(find.byKey(const ValueKey('customer-name')), 'Jean Bosco');
    await tester.enterText(find.byKey(const ValueKey('customer-limit')), '20000');
    await tapKey(tester, 'customer-save');
    expect(find.text('Jean Bosco'), findsOneWidget);
    await waitForToast(tester);

    // ── Sell 5 × 5,000 = 25,000 on credit: blocked ──
    await tapText(tester, 'Sell');
    for (var i = 0; i < 5; i++) {
      await tester.tap(find.byKey(const ValueKey('product-Rice 5kg')));
      await tester.pump();
    }
    await tapKey(tester, 'to-checkout');
    await tapText(tester, 'Credit');
    await tapKey(tester, 'choose-customer');
    await tapKey(tester, 'pick-Jean Bosco');
    expect(find.byKey(const ValueKey('credit-blocked')), findsOneWidget);
    expect(find.text('Credit limit exceeded'), findsWidgets);
    final blocked = tester.widget<FilledButton>(find.byKey(const ValueKey('complete-sale')));
    expect(blocked.onPressed, isNull, reason: 'checkout must be blocked');

    // ── Remove one: 20,000 is exactly the limit, allowed ──
    await tester.tap(find.byTooltip('Remove one Rice 5kg'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('credit-ok')), findsOneWidget);
    await tapKey(tester, 'complete-sale');
    expect(find.text('Sale complete'), findsOneWidget);
    expect(find.text('RWF 20,000'), findsWidgets);

    final customers = await repo.listCustomers();
    expect(customers.single.balance, 20000);
    expect((await repo.listProducts()).single.stock, 6);

    // ── Back to selling; then a repayment of 5,000 ──
    await tapKey(tester, 'new-sale');
    await tapText(tester, 'Customers');
    await tapKey(tester, 'customer-Jean Bosco');
    await tapKey(tester, 'record-repayment');
    await tester.enterText(find.byKey(const ValueKey('repayment-amount')), '5000');
    await tester.pumpAndSettle();
    await tapKey(tester, 'repayment-save');
    expect((await repo.getCustomer(customers.single.id))!.balance, 15000);
    expect(find.text('RWF 15,000'), findsWidgets);

    // ── Lock and unlock ──
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapText(tester, 'Home');
    await tester.tap(find.byTooltip('Lock app'));
    await tester.pumpAndSettle();
    expect(find.text('Enter PIN for Grace Uwase'), findsOneWidget);
    await enterPin(tester, '9999');
    expect(find.text('Wrong PIN. 4 attempts left.'), findsOneWidget);
    await enterPin(tester, '2580');
    expect(find.text("Today's sales"), findsOneWidget);
    expect(find.byKey(const ValueKey('today-total')), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(const ValueKey('today-total'))).data, 'RWF 20,000');

    // Everything made offline is waiting in the outbox for the cloud.
    expect(await repo.pendingCount(), greaterThan(0));
    s.sync.dispose();
  });
}
