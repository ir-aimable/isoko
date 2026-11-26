// Two phones against the real API (Node.js + PostgreSQL).
//
//   cd server && PORT=4100 npm run dev:embedded -- --fresh     # in one terminal
//   cd mobile && E2E_API_URL=http://localhost:4100 flutter test test/sync_e2e_test.dart
//
// Skipped when E2E_API_URL is not set.
import 'dart:io';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:isoko_pos/data/models.dart';
import 'package:isoko_pos/data/repository.dart';
import 'package:isoko_pos/logic/cart.dart';
import 'package:isoko_pos/sync/api_client.dart';
import 'package:isoko_pos/sync/sync_engine.dart';

import 'helpers.dart';

final apiUrl = Platform.environment['E2E_API_URL'];

SyncEngine engineFor(Repository repo) => SyncEngine(repo: repo, api: ApiClient(baseUrl: apiUrl!));

CartLine line(String productId, int qty) => CartLine(productId: productId, name: 'x', unitPrice: 5000, quantity: qty, stock: 999);

/// A phone number no other test run has used.
String freshPhone() => '078${(1000000 + Random().nextInt(8999999)).toString().substring(0, 7)}';

void main() {
  setUpAll(loadI18n);

  test('two phones sell on credit offline to the same customer: the cloud lets only one through', () async {
    // ── Phone A registers the shop and adds stock and a customer ──
    final a = await openTestRepo();
    final phone = freshPhone();
    final shop = await a.createShop(shopName: 'E2E Shop', ownerName: 'Grace Uwase', phone: phone, location: null, pin: '2580');
    final syncA = engineFor(a)..setCredentials(shop.owner.id, '2580');
    await syncA.syncNow();
    expect(syncA.state, SyncState.idle, reason: syncA.lastError);
    final rice = await a.saveProduct(name: 'Rice 5kg', unitPrice: 5000, stock: 20, userId: shop.owner.id);
    final bosco = await a.saveCustomer(fullName: 'Jean Bosco', creditLimit: 20000, openingBalance: 0);
    await syncA.syncNow();
    expect(await a.pendingCount(), 0);

    // ── Phone B restores the shop with the same PIN ──
    final b = await openTestRepo();
    final syncB = engineFor(b);
    final userB = await syncB.restore(phone: phone, pin: '2580');
    expect(userB.isOwner, isTrue);
    expect((await b.getCustomer(bosco))!.creditLimit, 20000);
    expect((await b.getProduct(rice))!.stock, 20);

    // ── Both phones are offline and each sells 15,000 on credit to Jean Bosco (limit 20,000) ──
    await a.createSale(lines: [line(rice, 3)], method: PaymentMethod.credit, customerId: bosco, userId: shop.owner.id);
    final saleB = await b.createSale(lines: [line(rice, 3)], method: PaymentMethod.credit, customerId: bosco, userId: userB.id);

    // ── They come back online: A first, then B ──
    await syncA.syncNow();
    await syncB.syncNow();
    final issues = await b.syncIssues();
    expect(issues.single.code, 'CREDIT_LIMIT_EXCEEDED');
    expect(issues.single.rowId, saleB);

    // ── The owner records that B's customer paid cash after all ──
    await b.settleSaleAs(saleB, PaymentMethod.cash);
    await syncB.syncNow();
    expect(await b.syncIssues(), isEmpty);
    expect(await b.pendingCount(), 0);
    await syncA.syncNow();

    // ── Both phones now agree with the cloud ──
    for (final repo in [a, b]) {
      expect((await repo.getCustomer(bosco))!.balance, 15000);
      expect((await repo.getProduct(rice))!.stock, 14);
    }
  }, skip: apiUrl == null ? 'set E2E_API_URL to run against a server' : false);

  test('an attendant added on one phone can log in on another; their edits to products are refused', () async {
    final a = await openTestRepo();
    final phone = freshPhone();
    final shop = await a.createShop(shopName: 'E2E Staff', ownerName: 'Grace Uwase', phone: phone, location: null, pin: '2580');
    final syncA = engineFor(a)..setCredentials(shop.owner.id, '2580');
    final rice = await a.saveProduct(name: 'Rice 5kg', unitPrice: 5000, stock: 5, userId: shop.owner.id);
    await a.saveUser(fullName: 'Eric Mugisha', role: Role.attendant, pin: '1357');
    await syncA.syncNow();
    expect(await a.pendingCount(), 0);

    final b = await openTestRepo();
    final syncB = engineFor(b);
    final eric = await syncB.restore(phone: phone, pin: '1357');
    expect(eric.role, Role.attendant);
    await b.createSale(lines: [line(rice, 1)], method: PaymentMethod.cash, customerId: null, userId: eric.id);
    await b.saveProduct(id: rice, name: 'Rice (cheap)', unitPrice: 1, stock: 4, userId: eric.id); // the UI hides this from attendants
    await syncB.syncNow();
    final codes = (await b.syncIssues()).map((i) => i.code).toSet();
    expect(codes, {'FORBIDDEN'});
    expect((await b.getProduct(rice))!.name, 'Rice 5kg', reason: 'the refused edit is undone on the phone');
    await syncA.syncNow();
    expect((await a.getProduct(rice))!.name, 'Rice 5kg');
    expect((await a.getProduct(rice))!.stock, 4); // the attendant's sale did arrive
  }, skip: apiUrl == null ? 'set E2E_API_URL to run against a server' : false);
}
