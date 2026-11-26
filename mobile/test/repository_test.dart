import 'package:flutter_test/flutter_test.dart';
import 'package:isoko_pos/data/models.dart';
import 'package:isoko_pos/data/repository.dart';
import 'package:isoko_pos/logic/cart.dart';
import 'package:isoko_pos/logic/credit.dart';

import 'helpers.dart';

CartLine line(String productId, int qty, {int price = 5000, int stock = 999}) =>
    CartLine(productId: productId, name: 'x', unitPrice: price, quantity: qty, stock: stock);

void main() {
  setUpAll(loadI18n);

  test('creating a shop stores the owner, a hashed PIN and a hashed recovery code', () async {
    final s = await seededRepo();
    final shop = (await s.repo.getShop())!;
    expect(shop.phone, '+250788123456');
    expect(shop.recoveryHash, startsWith(r'$2'));
    final owner = (await s.repo.getUser(s.ownerId))!;
    expect(owner.isOwner, isTrue);
    expect(owner.pinHash, isNot(contains('2580')));
    expect(await s.repo.hasher.verify('2580', owner.pinHash), isTrue);
    expect(await s.repo.hasher.verifyRecoveryCode(s.recoveryCode, shop.recoveryHash), isTrue);
  });

  group('stock is derived from adjustments and sales', () {
    test('opening stock, sale, restock, damage and void', () async {
      final s = await seededRepo();
      expect((await s.repo.getProduct(s.riceId))!.stock, 20);
      final saleId = await s.repo.createSale(lines: [line(s.riceId, 3, price: 7500)], method: PaymentMethod.cash, customerId: null, userId: s.ownerId);
      expect((await s.repo.getProduct(s.riceId))!.stock, 17);
      await s.repo.adjustStock(productId: s.riceId, quantity: 10, reason: StockReason.restock, userId: s.ownerId);
      await s.repo.adjustStock(productId: s.riceId, quantity: -2, reason: StockReason.damaged, userId: s.ownerId);
      expect((await s.repo.getProduct(s.riceId))!.stock, 25);
      await s.repo.voidSale(saleId);
      expect((await s.repo.getProduct(s.riceId))!.stock, 28);
    });

    test('editing the counted quantity records the difference', () async {
      final s = await seededRepo();
      await s.repo.saveProduct(id: s.riceId, name: 'Rice 5kg', unitPrice: 8000, stock: 15, userId: s.ownerId);
      final p = (await s.repo.getProduct(s.riceId))!;
      expect(p.stock, 15);
      expect(p.unitPrice, 8000);
      final adj = await s.repo.db.query('stock_adjustments', where: 'product_id = ?', whereArgs: [s.riceId], orderBy: 'created_at');
      expect(adj.map((a) => (a['quantity'], a['reason'])), [(20, 'opening'), (-5, 'correction')]);
    });

    test('cannot sell more than is in stock', () async {
      final s = await seededRepo();
      await expectLater(s.repo.createSale(lines: [line(s.riceId, 21)], method: PaymentMethod.cash, customerId: null, userId: s.ownerId),
        throwsA(isA<OutOfStock>().having((e) => e.available, 'available', 20)),
      );
    });

    test('a barcode can belong to one product only', () async {
      final s = await seededRepo();
      await s.repo.saveProduct(name: 'Soap', barcode: '6001', unitPrice: 1200, stock: 5, userId: s.ownerId);
      await expectLater(s.repo.saveProduct(name: 'Oil', barcode: '6001', unitPrice: 3000, stock: 5, userId: s.ownerId), throwsA(isA<AppException>()));
      expect((await s.repo.findProductByBarcode('6001'))!.name, 'Soap');
    });
  });

  group('credit limit (objective 3)', () {
    test('a credit sale within the limit raises the balance', () async {
      final s = await seededRepo();
      await s.repo.createSale(lines: [line(s.riceId, 4)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId);
      expect((await s.repo.getCustomer(s.boscoId))!.balance, 20000);
    });

    test('a credit sale above the limit is refused and nothing is saved', () async {
      final s = await seededRepo();
      await expectLater(
        s.repo.createSale(lines: [line(s.riceId, 5)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId),
        throwsA(isA<CreditLimitExceeded>().having((e) => e.decision.shortBy, 'shortBy', 5000)),
      );
      expect((await s.repo.getCustomer(s.boscoId))!.balance, 0);
      expect(await s.repo.db.query('sales'), isEmpty);
      expect(await s.repo.db.query('sale_items'), isEmpty);
      expect((await s.repo.getProduct(s.riceId))!.stock, 20);
      expect(await s.repo.pendingCount(), 3); // only product, its opening stock and the customer
    });

    test('tax counts towards the limit', () async {
      final s = await seededRepo();
      final shop = (await s.repo.getShop())!;
      await s.repo.updateShop(shopName: shop.shopName, phone: shop.phone, location: shop.location, taxRateBp: 1800, lowStockThreshold: 5);
      await expectLater(s.repo.createSale(lines: [line(s.riceId, 4)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId),
        throwsA(isA<CreditLimitExceeded>()),
      );
    });

    test('opening balance, repayments and voids all count', () async {
      final repo = (await seededRepo()).repo;
      final owner = (await repo.listUsers()).first.id;
      final rice = (await repo.listProducts()).first.id;
      final c = await repo.saveCustomer(fullName: 'Aline', creditLimit: 10000, openingBalance: 8000);
      Future<String> sell(int qty) => repo.createSale(lines: [line(rice, qty, price: 1000)], method: PaymentMethod.credit, customerId: c, userId: owner);

      await expectLater(sell(3), throwsA(isA<CreditLimitExceeded>()));
      await repo.createRepayment(customerId: c, amount: 5000, method: RepaymentMethod.momo, userId: owner);
      final id = await sell(3);
      expect((await repo.getCustomer(c))!.balance, 6000);
      await repo.voidSale(id);
      expect((await repo.getCustomer(c))!.balance, 3000);

      final ledger = await repo.customerLedger(c);
      expect(ledger.single.kind, LedgerKind.repayment);
    });

    test('a repayment cannot exceed what is owed', () async {
      final s = await seededRepo();
      await expectLater(s.repo.createRepayment(customerId: s.boscoId, amount: 1, method: RepaymentMethod.cash, userId: s.ownerId), throwsA(isA<AppException>()));
    });

    test('a customer who still owes cannot be deleted', () async {
      final s = await seededRepo();
      await s.repo.createSale(lines: [line(s.riceId, 1)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId);
      await expectLater(s.repo.deleteCustomer(s.boscoId), throwsA(isA<AppException>()));
    });
  });

  group('sync support', () {
    test('the outbox holds every change in cloud format, sales with their lines', () async {
      final s = await seededRepo();
      final saleId = await s.repo.createSale(lines: [line(s.riceId, 2, price: 7500)], method: PaymentMethod.cash, customerId: null, userId: s.ownerId);
      final batch = await s.repo.outboxBatch();
      expect(batch.changes.map((c) => c['table']), ['products', 'customers', 'stock_adjustments', 'sales']);
      final sale = batch.changes.last['row']! as Map<String, Object?>;
      expect(sale['id'], saleId);
      expect(sale['items'], [
        {'line_no': 1, 'product_id': s.riceId, 'quantity': 2, 'unit_price': 7500},
      ]);
      expect(sale.containsKey('total'), isFalse, reason: 'totals are derived, never sent');
    });

    test('confirmPush clears delivered rows, keeps rows edited meanwhile, and records refusals', () async {
      final s = await seededRepo();
      final batch = await s.repo.outboxBatch();
      await Future<void>.delayed(const Duration(milliseconds: 2));
      await s.repo.saveCustomer(id: s.boscoId, fullName: 'Jean Bosco N.', creditLimit: 20000, openingBalance: 0); // edited during push
      await s.repo.confirmPush(
        accepted: [(table: 'products', id: s.riceId), (table: 'customers', id: s.boscoId)],
        rejected: [(table: 'stock_adjustments', id: (batch.changes[2]['row']! as Map)['id'] as String, code: 'VALIDATION', reason: 'bad')],
        stamps: batch.stamps,
      );
      final left = await s.repo.db.query('outbox');
      expect(left.map((r) => r['table_name']), ['customers']);
      expect((await s.repo.syncIssues()).single.code, 'VALIDATION');
    });

    test('pulled rows are merged with last-write-wins', () async {
      final s = await seededRepo();
      final old = DateTime.utc(2020).toIso8601String();
      final future = DateTime.now().toUtc().add(const Duration(days: 1)).toIso8601String();
      await s.repo.applyPull({
        'products': [
          {'id': s.riceId, 'name': 'Stale name', 'barcode': null, 'unit_price': 1, 'created_at': old, 'updated_at': old, 'deleted_at': null},
        ],
        'customers': [
          {'id': s.boscoId, 'full_name': 'Jean Bosco (cloud)', 'phone': null, 'credit_limit': 50000, 'opening_balance': 0, 'created_at': old, 'updated_at': future, 'deleted_at': null},
        ],
      });
      expect((await s.repo.getProduct(s.riceId))!.name, 'Rice 5kg');
      expect((await s.repo.getCustomer(s.boscoId))!.creditLimit, 50000);
    });

    test('a sale pulled from another phone counts in stock and balance', () async {
      final s = await seededRepo();
      final now = DateTime.now().toUtc().toIso8601String();
      await s.repo.applyPull({
        'sales': [
          {
            'id': s.repo.newId(), 'user_id': s.ownerId, 'customer_id': s.boscoId, 'receipt_no': 'R-OTHER', 'payment_method': 'credit',
            'tax_rate_bp': 0, 'created_at': now, 'updated_at': now, 'voided_at': null, 'rev': 9,
            'items': [{'line_no': 1, 'product_id': s.riceId, 'quantity': 3, 'unit_price': 5000}],
          },
        ],
      });
      expect((await s.repo.getProduct(s.riceId))!.stock, 17);
      expect((await s.repo.getCustomer(s.boscoId))!.balance, 15000);
      // ...so this phone now blocks a sale it would have allowed before.
      await expectLater(s.repo.createSale(lines: [line(s.riceId, 2)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId),
        throwsA(isA<CreditLimitExceeded>()),
      );
    });
  });

  test('reports: totals by method, per day, top products, outstanding credit', () async {
    final s = await seededRepo();
    await s.repo.createSale(lines: [line(s.riceId, 2, price: 7500)], method: PaymentMethod.cash, customerId: null, userId: s.ownerId);
    await s.repo.createSale(lines: [line(s.riceId, 1, price: 7500)], method: PaymentMethod.momo, customerId: null, userId: s.ownerId);
    await s.repo.createSale(lines: [line(s.riceId, 2, price: 5000)], method: PaymentMethod.credit, customerId: s.boscoId, userId: s.ownerId);
    final today = DateTime.now();
    final r = await s.repo.report(from: DateTime(today.year, today.month, today.day), to: DateTime(today.year, today.month, today.day + 1));
    expect(r.salesCount, 3);
    expect(r.total, 32500);
    expect(r.byMethod, {PaymentMethod.cash: 15000, PaymentMethod.momo: 7500, PaymentMethod.credit: 10000});
    expect(r.perDay.values.single, 32500);
    expect(r.topProducts.single.quantity, 5);
    expect(await s.repo.outstandingCredit(), (total: 10000, count: 1));
    expect(await s.repo.stockValue(), 15 * 7500);
  });

  test('the owner cannot be demoted or removed; staff can', () async {
    final s = await seededRepo();
    await expectLater(s.repo.saveUser(id: s.ownerId, fullName: 'Grace', role: Role.attendant), throwsA(isA<AppException>()));
    await expectLater(s.repo.deleteUser(s.ownerId), throwsA(isA<AppException>()));
    final eric = await s.repo.saveUser(fullName: 'Eric Mugisha', role: Role.attendant, pin: '1357');
    await s.repo.deleteUser(eric);
    expect((await s.repo.listUsers()).map((u) => u.fullName), ['Grace Uwase']);
  });

  test('wipe removes every record', () async {
    final s = await seededRepo();
    await s.repo.wipe();
    expect(await s.repo.getShop(), isNull);
    expect(await s.repo.pendingCount(), 0);
  });
}
