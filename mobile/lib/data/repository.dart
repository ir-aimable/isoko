import 'dart:async';
import 'dart:math';

import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';

import '../i18n/i18n.dart';
import '../logic/cart.dart';
import '../logic/credit.dart';
import '../logic/phone.dart';
import 'database.dart';
import 'models.dart';
import 'security.dart';

/// A problem the person can fix; [message] is already translated.
class AppException implements Exception {
  const AppException(this.message);
  final String message;
  @override
  String toString() => message;
}

class OutOfStock implements Exception {
  const OutOfStock(this.productName, this.available);
  final String productName;
  final int available;
}

/// Tables the phone sends to the cloud, parents before children.
const syncTables = ['shops', 'users', 'products', 'customers', 'stock_adjustments', 'sales', 'repayments'];

/// Columns of each synced table as sent to / received from the cloud (besides `id`).
const syncColumns = <String, List<String>>{
  'shops': ['shop_name', 'phone', 'location', 'tax_rate_bp', 'low_stock_threshold', 'currency', 'recovery_hash', 'created_at', 'updated_at'],
  'users': ['full_name', 'role', 'pin_hash', 'created_at', 'updated_at', 'deleted_at'],
  'products': ['name', 'barcode', 'unit_price', 'created_at', 'updated_at', 'deleted_at'],
  'customers': ['full_name', 'phone', 'credit_limit', 'opening_balance', 'created_at', 'updated_at', 'deleted_at'],
  'stock_adjustments': ['product_id', 'user_id', 'quantity', 'reason', 'created_at'],
  'sales': ['user_id', 'customer_id', 'receipt_no', 'payment_method', 'tax_rate_bp', 'created_at', 'updated_at', 'voided_at'],
  'repayments': ['customer_id', 'user_id', 'amount', 'method', 'note', 'created_at', 'updated_at', 'voided_at'],
};

/// Columns a later edit may change on history tables (sales, repayments).
const _editable = <String, List<String>>{
  'sales': ['customer_id', 'payment_method', 'updated_at', 'voided_at'],
  'repayments': ['updated_at', 'voided_at'],
};

class Repository {
  Repository(this.db, {Hasher? hasher, DateTime Function()? clock})
      : hasher = hasher ?? const Hasher(),
        _clock = clock ?? DateTime.now;

  final Database db;
  final Hasher hasher;
  final DateTime Function() _clock;
  final _uuid = const Uuid();
  final _changes = StreamController<bool>.broadcast();

  /// Fires after every write. `true` = made on this phone (needs syncing), `false` = arrived from the cloud.
  Stream<bool> get changes => _changes.stream;

  String _now() => _clock().toUtc().toIso8601String();
  String newId() => _uuid.v4();

  void _changed({bool local = true}) {
    if (!_changes.isClosed) _changes.add(local);
  }

  Future<void> _enqueue(DatabaseExecutor tx, String table, String id) => tx.rawInsert(
        'INSERT INTO outbox (table_name, row_id, queued_at) VALUES (?,?,?) '
        'ON CONFLICT(table_name, row_id) DO UPDATE SET queued_at = excluded.queued_at',
        [table, id, _now()],
      );

  // ─────────────────────────── Meta ───────────────────────────

  Future<String?> getMeta(String key) async {
    final r = await db.query('meta', where: 'key = ?', whereArgs: [key]);
    return r.isEmpty ? null : r.first['value'] as String?;
  }

  Future<void> setMeta(String key, String? value) =>
      db.insert('meta', {'key': key, 'value': value}, conflictAlgorithm: ConflictAlgorithm.replace);

  // ─────────────────────────── Shop ───────────────────────────

  Future<Shop?> getShop() async {
    final r = await db.query('shops', limit: 1);
    return r.isEmpty ? null : Shop.fromRow(r.first);
  }

  /// Creates the shop and its owner on this phone (works offline; the sync
  /// engine registers it in the cloud later). Returns the owner's recovery
  /// code, to be shown once.
  Future<({Shop shop, User owner, String recoveryCode})> createShop({
    required String shopName,
    required String ownerName,
    required String phone,
    required String? location,
    required String pin,
  }) async {
    final normalized = normalizePhone(phone);
    if (normalized == null) throw AppException(tr('errors.phoneInvalid'));
    final ts = _now();
    final recovery = await hasher.newRecoveryCode();
    final pinHash = await hasher.hash(pin);
    final shopId = newId();
    final ownerId = newId();
    await db.transaction((tx) async {
      for (final t in dataTables) {
        await tx.delete(t);
      }
      await tx.insert('shops', {
        'id': shopId,
        'shop_name': shopName.trim(),
        'phone': normalized,
        'location': (location?.trim().isEmpty ?? true) ? null : location!.trim(),
        'tax_rate_bp': 0,
        'low_stock_threshold': 5,
        'currency': 'RWF',
        'recovery_hash': recovery.hash,
        'created_at': ts,
        'updated_at': ts,
      });
      await tx.insert('users', {
        'id': ownerId,
        'full_name': ownerName.trim(),
        'role': 'admin',
        'is_owner': 1,
        'pin_hash': pinHash,
        'created_at': ts,
        'updated_at': ts,
      });
      // Shop and owner reach the cloud through /auth/register, not the outbox.
    });
    _changed();
    return (shop: (await getShop())!, owner: (await getUser(ownerId))!, recoveryCode: recovery.code);
  }

  Future<void> updateShop({
    required String shopName,
    required String phone,
    required String? location,
    required int taxRateBp,
    required int lowStockThreshold,
  }) async {
    final shop = await getShop();
    if (shop == null) return;
    final normalized = normalizePhone(phone);
    if (normalized == null) throw AppException(tr('errors.phoneInvalid'));
    if (normalized != shop.phone && await getMeta('cloud_registered') == '1') {
      // The number is the shop's cloud login: it can only change before the first backup.
      throw AppException(tr('errors.phoneLocked'));
    }
    await db.transaction((tx) async {
      await tx.update(
        'shops',
        {
          'shop_name': shopName.trim(),
          'phone': normalized,
          'location': (location?.trim().isEmpty ?? true) ? null : location!.trim(),
          'tax_rate_bp': taxRateBp,
          'low_stock_threshold': lowStockThreshold,
          'updated_at': _now(),
        },
        where: 'id = ?',
        whereArgs: [shop.id],
      );
      if (await getMetaTx(tx, 'cloud_registered') == '1') await _enqueue(tx, 'shops', shop.id);
    });
    _changed();
  }

  Future<String?> getMetaTx(DatabaseExecutor tx, String key) async {
    final r = await tx.query('meta', where: 'key = ?', whereArgs: [key]);
    return r.isEmpty ? null : r.first['value'] as String?;
  }

  /// Replaces the owner's recovery code; the old one stops working. Returns the new code (show once).
  Future<String> createRecoveryCode() async {
    final shop = await getShop();
    if (shop == null) throw AppException(tr('errors.noShop'));
    final recovery = await hasher.newRecoveryCode();
    await db.transaction((tx) async {
      await tx.update('shops', {'recovery_hash': recovery.hash, 'updated_at': _now()}, where: 'id = ?', whereArgs: [shop.id]);
      if (await getMetaTx(tx, 'cloud_registered') == '1') await _enqueue(tx, 'shops', shop.id);
    });
    _changed();
    return recovery.code;
  }

  /// New owner PIN + next recovery code after "Forgot PIN".
  /// [queue]: also send to the cloud (offline reset). After a cloud reset the server already has them.
  Future<void> applyPinReset({required String userId, required String pinHash, required String recoveryHash, required bool queue}) async {
    final shop = await getShop();
    if (shop == null) throw AppException(tr('errors.noShop'));
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('users', {'pin_hash': pinHash, 'updated_at': ts}, where: 'id = ?', whereArgs: [userId]);
      await tx.update('shops', {'recovery_hash': recoveryHash, 'updated_at': ts}, where: 'id = ?', whereArgs: [shop.id]);
      if (queue) {
        await _enqueue(tx, 'users', userId);
        await _enqueue(tx, 'shops', shop.id);
      }
    });
    _changed(local: queue);
  }

  // ─────────────────────────── Staff ───────────────────────────

  Future<List<User>> listUsers() async {
    final rows = await db.query('users', where: 'deleted_at IS NULL', orderBy: "is_owner DESC, role = 'admin' DESC, full_name COLLATE NOCASE");
    return rows.map(User.fromRow).toList();
  }

  Future<User?> getUser(String id) async {
    final r = await db.query('users', where: 'id = ?', whereArgs: [id]);
    return r.isEmpty ? null : User.fromRow(r.first);
  }

  Future<String> saveUser({String? id, required String fullName, required Role role, String? pin}) async {
    final existing = id == null ? null : await getUser(id);
    if (existing != null && existing.isOwner && role != Role.admin) throw AppException(tr('staff.ownerStaysAdmin'));
    final pinHash = pin != null && pin.isNotEmpty ? await hasher.hash(pin) : existing?.pinHash;
    if (pinHash == null) throw AppException(tr('errors.pinRequired'));
    final ts = _now();
    final userId = id ?? newId();
    await db.transaction((tx) async {
      if (existing == null) {
        await tx.insert('users', {
          'id': userId, 'full_name': fullName.trim(), 'role': role.name, 'is_owner': 0, 'pin_hash': pinHash,
          'created_at': ts, 'updated_at': ts,
        });
      } else {
        await tx.update('users', {'full_name': fullName.trim(), 'role': role.name, 'pin_hash': pinHash, 'updated_at': ts},
            where: 'id = ?', whereArgs: [userId]);
      }
      await _enqueue(tx, 'users', userId);
    });
    _changed();
    return userId;
  }

  Future<void> deleteUser(String id) async {
    final u = await getUser(id);
    if (u == null) return;
    if (u.isOwner) throw AppException(tr('staff.ownerStaysAdmin'));
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('users', {'deleted_at': ts, 'updated_at': ts}, where: 'id = ?', whereArgs: [id]);
      await _enqueue(tx, 'users', id);
    });
    _changed();
  }

  // ─────────────────────────── Products & stock ───────────────────────────

  static const _productSelect = '''
    SELECT p.*, ps.stock_qty FROM products p JOIN product_stock ps ON ps.product_id = p.id''';

  Future<List<Product>> listProducts({String search = ''}) async {
    final q = '%${search.trim()}%';
    final rows = await db.rawQuery(
      "$_productSelect WHERE p.deleted_at IS NULL AND (p.name LIKE ? OR IFNULL(p.barcode,'') LIKE ?) ORDER BY p.name COLLATE NOCASE",
      [q, q],
    );
    return rows.map(Product.fromRow).toList();
  }

  Future<Product?> getProduct(String id) async {
    final r = await db.rawQuery('$_productSelect WHERE p.id = ?', [id]);
    return r.isEmpty ? null : Product.fromRow(r.first);
  }

  Future<Product?> findProductByBarcode(String barcode) async {
    final r = await db.rawQuery('$_productSelect WHERE p.barcode = ? AND p.deleted_at IS NULL LIMIT 1', [barcode.trim()]);
    return r.isEmpty ? null : Product.fromRow(r.first);
  }

  Future<List<Product>> lowStockProducts(int threshold) async {
    final rows = await db.rawQuery(
      '$_productSelect WHERE p.deleted_at IS NULL AND ps.stock_qty <= ? ORDER BY ps.stock_qty, p.name COLLATE NOCASE',
      [threshold],
    );
    return rows.map(Product.fromRow).toList();
  }

  /// Adds or edits a product. [stock] is the quantity the trader counted on the shelf:
  /// the difference from the current level is recorded as a stock adjustment.
  Future<String> saveProduct({String? id, required String name, String? barcode, required int unitPrice, required int stock, required String userId}) async {
    final code = (barcode?.trim().isEmpty ?? true) ? null : barcode!.trim();
    final productId = id ?? newId();
    if (code != null) {
      final clash = await db.query('products', columns: ['name'], where: 'barcode = ? AND id != ? AND deleted_at IS NULL', whereArgs: [code, productId]);
      if (clash.isNotEmpty) throw AppException(tr('errors.barcodeUsed', {'name': clash.first['name']}));
    }
    final existing = id == null ? null : await getProduct(id);
    final ts = _now();
    await db.transaction((tx) async {
      if (existing == null) {
        await tx.insert('products', {'id': productId, 'name': name.trim(), 'barcode': code, 'unit_price': unitPrice, 'created_at': ts, 'updated_at': ts});
      } else {
        await tx.update('products', {'name': name.trim(), 'barcode': code, 'unit_price': unitPrice, 'updated_at': ts}, where: 'id = ?', whereArgs: [productId]);
      }
      await _enqueue(tx, 'products', productId);
      final diff = stock - (existing?.stock ?? 0);
      if (diff != 0) {
        await _insertAdjustment(tx, productId, userId, diff, existing == null ? StockReason.opening : StockReason.correction);
      }
    });
    _changed();
    return productId;
  }

  Future<void> _insertAdjustment(DatabaseExecutor tx, String productId, String userId, int quantity, StockReason reason) async {
    final id = newId();
    await tx.insert('stock_adjustments', {
      'id': id, 'product_id': productId, 'user_id': userId, 'quantity': quantity, 'reason': reason.name, 'created_at': _now(),
    });
    await _enqueue(tx, 'stock_adjustments', id);
  }

  /// Goods received (+) or damaged / lost (−).
  Future<void> adjustStock({required String productId, required int quantity, required StockReason reason, required String userId}) async {
    if (quantity == 0) return;
    await db.transaction((tx) => _insertAdjustment(tx, productId, userId, quantity, reason));
    _changed();
  }

  Future<void> deleteProduct(String id) async {
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('products', {'deleted_at': ts, 'updated_at': ts}, where: 'id = ?', whereArgs: [id]);
      await _enqueue(tx, 'products', id);
    });
    _changed();
  }

  // ─────────────────────────── Customers ───────────────────────────

  static const _customerSelect = '''
    SELECT c.*, b.balance FROM customers c JOIN customer_balances b ON b.customer_id = c.id''';

  Future<List<Customer>> listCustomers({String search = '', bool onlyOwing = false}) async {
    final q = '%${search.trim()}%';
    // Numbers are stored as +2507…, so typing "0788" must still find "+250788…".
    final digits = RegExp('[a-zA-Z]').hasMatch(search) ? '' : search.replaceAll(RegExp(r'\D'), '').replaceFirst(RegExp('^0'), '');
    final phoneQ = digits.length >= 3 ? '%$digits%' : q;
    final rows = await db.rawQuery(
      "$_customerSelect WHERE c.deleted_at IS NULL AND (c.full_name LIKE ? OR IFNULL(c.phone,'') LIKE ? OR IFNULL(c.phone,'') LIKE ?)"
      '${onlyOwing ? ' AND b.balance > 0' : ''} ORDER BY b.balance DESC, c.full_name COLLATE NOCASE',
      [q, q, phoneQ],
    );
    return rows.map(Customer.fromRow).toList();
  }

  Future<Customer?> getCustomer(String id) async {
    final r = await db.rawQuery('$_customerSelect WHERE c.id = ?', [id]);
    return r.isEmpty ? null : Customer.fromRow(r.first);
  }

  Future<String> saveCustomer({String? id, required String fullName, String? phone, required int creditLimit, required int openingBalance}) async {
    final customerId = id ?? newId();
    final ts = _now();
    final p = (phone?.trim().isEmpty ?? true) ? null : (normalizePhone(phone) ?? phone!.trim());
    await db.transaction((tx) async {
      final values = {'full_name': fullName.trim(), 'phone': p, 'credit_limit': creditLimit, 'opening_balance': openingBalance, 'updated_at': ts};
      if (id == null) {
        await tx.insert('customers', {'id': customerId, 'created_at': ts, ...values});
      } else {
        await tx.update('customers', values, where: 'id = ?', whereArgs: [customerId]);
      }
      await _enqueue(tx, 'customers', customerId);
    });
    _changed();
    return customerId;
  }

  Future<void> deleteCustomer(String id) async {
    final c = await getCustomer(id);
    if (c == null) return;
    if (c.balance > 0) throw AppException(tr('customerForm.stillOwesText', {'name': c.fullName, 'amount': c.balance}));
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('customers', {'deleted_at': ts, 'updated_at': ts}, where: 'id = ?', whereArgs: [id]);
      await _enqueue(tx, 'customers', id);
    });
    _changed();
  }

  /// Credit sales and repayments for one customer, newest first.
  Future<List<LedgerEntry>> customerLedger(String customerId) async {
    final rows = await db.rawQuery('''
      SELECT 'sale' AS kind, sale_id AS id, total AS amount, created_at, receipt_no AS label
        FROM sale_totals WHERE customer_id = ? AND payment_method = 'credit' AND voided_at IS NULL
      UNION ALL
      SELECT 'repayment' AS kind, id, amount, created_at, method AS label
        FROM repayments WHERE customer_id = ? AND voided_at IS NULL
      ORDER BY created_at DESC''', [customerId, customerId]);
    return rows.map(LedgerEntry.fromRow).toList();
  }

  // ─────────────────────────── Sales ───────────────────────────

  String _receiptNo() {
    final d = _clock();
    String two(int n) => n.toString().padLeft(2, '0');
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    final rnd = Random.secure();
    final tail = List.generate(5, (_) => chars[rnd.nextInt(chars.length)]).join();
    return 'R${two(d.year % 100)}${two(d.month)}${two(d.day)}-$tail';
  }

  /// Saves a sale with its lines. Stock and the customer's credit limit are
  /// checked again inside the same transaction, so nothing that changed since
  /// the checkout screen was drawn can slip through.
  ///
  /// Throws [OutOfStock] or [CreditLimitExceeded].
  Future<String> createSale({
    required List<CartLine> lines,
    required PaymentMethod method,
    required String? customerId,
    required String userId,
  }) async {
    if (lines.isEmpty) throw AppException(tr('errors.emptyCart'));
    if (method == PaymentMethod.credit && customerId == null) throw AppException(tr('errors.pickCustomer'));
    final shop = await getShop();
    if (shop == null) throw AppException(tr('errors.noShop'));
    final saleId = newId();
    final ts = _now();
    final totals = computeTotals(lines, shop.taxRateBp);

    await db.transaction((tx) async {
      // Stock: the same product may appear on one line only, but be safe and sum.
      final wanted = <String, int>{};
      for (final l in lines) {
        wanted[l.productId] = (wanted[l.productId] ?? 0) + l.quantity;
      }
      for (final entry in wanted.entries) {
        final r = await tx.rawQuery('SELECT p.name, ps.stock_qty FROM products p JOIN product_stock ps ON ps.product_id = p.id WHERE p.id = ?', [entry.key]);
        final available = r.isEmpty ? 0 : r.first['stock_qty']! as int;
        if (entry.value > available) throw OutOfStock(r.isEmpty ? '?' : r.first['name']! as String, available);
      }

      if (method == PaymentMethod.credit) {
        final r = await tx.rawQuery(
          'SELECT c.credit_limit, b.balance FROM customers c JOIN customer_balances b ON b.customer_id = c.id WHERE c.id = ? AND c.deleted_at IS NULL',
          [customerId],
        );
        if (r.isEmpty) throw AppException(tr('errors.pickCustomer'));
        final decision = approveCreditSale(balance: r.first['balance']! as int, creditLimit: r.first['credit_limit']! as int, saleAmount: totals.total);
        if (!decision.approved) throw CreditLimitExceeded(decision);
      }

      await tx.insert('sales', {
        'id': saleId,
        'user_id': userId,
        'customer_id': customerId,
        'receipt_no': _receiptNo(),
        'payment_method': method.name,
        'tax_rate_bp': shop.taxRateBp,
        'created_at': ts,
        'updated_at': ts,
      });
      var lineNo = 1;
      for (final l in lines) {
        await tx.insert('sale_items', {'sale_id': saleId, 'line_no': lineNo++, 'product_id': l.productId, 'quantity': l.quantity, 'unit_price': l.unitPrice});
      }
      await _enqueue(tx, 'sales', saleId);
    });
    _changed();
    return saleId;
  }

  static const _saleSummarySelect = '''
    SELECT t.sale_id, t.receipt_no, t.payment_method, t.total, t.created_at, t.voided_at,
           c.full_name AS customer_name, u.full_name AS user_name,
           (SELECT SUM(quantity) FROM sale_items i WHERE i.sale_id = t.sale_id) AS item_count
    FROM sale_totals t
    LEFT JOIN customers c ON c.id = t.customer_id
    LEFT JOIN users u ON u.id = t.user_id''';

  /// Sales between [from] and [to] (UTC instants), newest first.
  Future<List<SaleSummary>> listSales({required DateTime from, required DateTime to, int? limit}) async {
    final rows = await db.rawQuery(
      '$_saleSummarySelect WHERE t.created_at >= ? AND t.created_at < ? ORDER BY t.created_at DESC${limit != null ? ' LIMIT $limit' : ''}',
      [from.toUtc().toIso8601String(), to.toUtc().toIso8601String()],
    );
    return rows.map(SaleSummary.fromRow).toList();
  }

  Future<SaleDetail?> getSale(String id) async {
    final r = await db.rawQuery('''
      SELECT t.*, c.full_name AS customer_name, u.full_name AS user_name
      FROM sale_totals t LEFT JOIN customers c ON c.id = t.customer_id LEFT JOIN users u ON u.id = t.user_id
      WHERE t.sale_id = ?''', [id]);
    if (r.isEmpty) return null;
    final s = r.first;
    final items = await db.rawQuery('''
      SELECT IFNULL(p.name, '?') AS name, i.quantity, i.unit_price FROM sale_items i
      LEFT JOIN products p ON p.id = i.product_id WHERE i.sale_id = ? ORDER BY i.line_no''', [id]);
    return SaleDetail(
      id: id,
      receiptNo: s['receipt_no']! as String,
      paymentMethod: PaymentMethod.values.byName(s['payment_method']! as String),
      taxRateBp: s['tax_rate_bp']! as int,
      subtotal: s['subtotal']! as int,
      tax: s['tax']! as int,
      total: s['total']! as int,
      createdAt: s['created_at']! as String,
      voidedAt: s['voided_at'] as String?,
      customerId: s['customer_id'] as String?,
      customerName: s['customer_name'] as String?,
      userName: s['user_name'] as String?,
      items: items.map((i) => SaleItemView(productName: i['name']! as String, quantity: i['quantity']! as int, unitPrice: i['unit_price']! as int)).toList(),
    );
  }

  /// Cancels a sale: its goods return to stock and a credit sale leaves the customer's balance.
  Future<void> voidSale(String id) async {
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('sales', {'voided_at': ts, 'updated_at': ts}, where: 'id = ? AND voided_at IS NULL', whereArgs: [id]);
      await _enqueue(tx, 'sales', id);
      await tx.delete('sync_issues', where: 'table_name = ? AND row_id = ?', whereArgs: ['sales', id]);
    });
    _changed();
  }

  /// The customer paid a refused credit sale in cash after all.
  Future<void> settleSaleAs(String id, PaymentMethod method) async {
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('sales', {'payment_method': method.name, 'updated_at': ts}, where: 'id = ?', whereArgs: [id]);
      await _enqueue(tx, 'sales', id);
      await tx.delete('sync_issues', where: 'table_name = ? AND row_id = ?', whereArgs: ['sales', id]);
    });
    _changed();
  }

  // ─────────────────────────── Repayments ───────────────────────────

  Future<String> createRepayment({required String customerId, required int amount, required RepaymentMethod method, String? note, required String userId}) async {
    if (amount <= 0) throw AppException(tr('repayment.errAmount'));
    final id = newId();
    final ts = _now();
    await db.transaction((tx) async {
      final r = await tx.rawQuery('SELECT balance FROM customer_balances WHERE customer_id = ?', [customerId]);
      final balance = r.isEmpty ? 0 : r.first['balance']! as int;
      if (amount > balance) throw AppException(tr('repayment.errTooMuch', {'amount': balance}));
      await tx.insert('repayments', {
        'id': id, 'customer_id': customerId, 'user_id': userId, 'amount': amount, 'method': method.name,
        'note': (note?.trim().isEmpty ?? true) ? null : note!.trim(), 'created_at': ts, 'updated_at': ts,
      });
      await _enqueue(tx, 'repayments', id);
    });
    _changed();
    return id;
  }

  Future<void> voidRepayment(String id) async {
    final ts = _now();
    await db.transaction((tx) async {
      await tx.update('repayments', {'voided_at': ts, 'updated_at': ts}, where: 'id = ?', whereArgs: [id]);
      await _enqueue(tx, 'repayments', id);
    });
    _changed();
  }

  // ─────────────────────────── Reports ───────────────────────────

  /// Totals for sales made between [from] and [to] (local times).
  Future<PeriodReport> report({required DateTime from, required DateTime to}) async {
    final args = [from.toUtc().toIso8601String(), to.toUtc().toIso8601String()];
    final sales = await db.rawQuery(
      'SELECT payment_method, total, created_at FROM sale_totals WHERE voided_at IS NULL AND created_at >= ? AND created_at < ?',
      args,
    );
    final byMethod = {for (final m in PaymentMethod.values) m: 0};
    final perDay = <String, int>{};
    var total = 0;
    for (final s in sales) {
      final amount = s['total']! as int;
      total += amount;
      final m = PaymentMethod.values.byName(s['payment_method']! as String);
      byMethod[m] = byMethod[m]! + amount;
      final day = DateTime.parse(s['created_at']! as String).toLocal();
      final key = '${day.year}-${day.month.toString().padLeft(2, '0')}-${day.day.toString().padLeft(2, '0')}';
      perDay[key] = (perDay[key] ?? 0) + amount;
    }
    final repaid = await db.rawQuery(
      'SELECT IFNULL(SUM(amount), 0) AS total FROM repayments WHERE voided_at IS NULL AND created_at >= ? AND created_at < ?',
      args,
    );
    final top = await db.rawQuery('''
      SELECT IFNULL(p.name, '?') AS name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue
      FROM sale_items i JOIN sales s ON s.id = i.sale_id LEFT JOIN products p ON p.id = i.product_id
      WHERE s.voided_at IS NULL AND s.created_at >= ? AND s.created_at < ?
      GROUP BY i.product_id ORDER BY quantity DESC, revenue DESC LIMIT 5''', args);
    return PeriodReport(
      salesCount: sales.length,
      total: total,
      byMethod: byMethod,
      repayments: repaid.first['total']! as int,
      perDay: perDay,
      topProducts: top.map((r) => TopProduct(name: r['name']! as String, quantity: r['quantity']! as int, revenue: r['revenue']! as int)).toList(),
    );
  }

  Future<({int total, int count})> outstandingCredit() async {
    final r = await db.rawQuery('''
      SELECT IFNULL(SUM(b.balance), 0) AS total, COUNT(*) AS n FROM customer_balances b
      JOIN customers c ON c.id = b.customer_id WHERE c.deleted_at IS NULL AND b.balance > 0''');
    return (total: r.first['total']! as int, count: r.first['n']! as int);
  }

  Future<int> stockValue() async {
    final r = await db.rawQuery('''
      SELECT IFNULL(SUM(MAX(ps.stock_qty, 0) * p.unit_price), 0) AS v FROM products p
      JOIN product_stock ps ON ps.product_id = p.id WHERE p.deleted_at IS NULL''');
    return r.first['v']! as int;
  }

  // ─────────────────────────── Sync support ───────────────────────────

  Future<int> pendingCount() async => Sqflite.firstIntValue(await db.rawQuery('SELECT COUNT(*) FROM outbox')) ?? 0;

  Future<List<SyncIssue>> syncIssues() async =>
      (await db.query('sync_issues', orderBy: 'created_at DESC')).map(SyncIssue.fromRow).toList();

  /// Send the record again (after fixing whatever the cloud refused).
  Future<void> retryIssue(SyncIssue issue) async {
    await db.transaction((tx) async {
      await tx.delete('sync_issues', where: 'table_name = ? AND row_id = ?', whereArgs: [issue.table, issue.rowId]);
      await _enqueue(tx, issue.table, issue.rowId);
    });
    _changed();
  }

  /// The next batch of queued changes in the cloud's row format, plus the
  /// queued_at stamps used to confirm them afterwards.
  Future<({List<Map<String, Object?>> changes, Map<String, String> stamps})> outboxBatch({int limit = 200}) async {
    final order = syncTables.indexed.map((e) => "WHEN '${e.$2}' THEN ${e.$1}").join(' ');
    final queued = await db.rawQuery('SELECT * FROM outbox ORDER BY CASE table_name $order END, queued_at LIMIT ?', [limit]);
    final changes = <Map<String, Object?>>[];
    final stamps = <String, String>{};
    for (final q in queued) {
      final table = q['table_name']! as String;
      final id = q['row_id']! as String;
      final r = await db.query(table, where: 'id = ?', whereArgs: [id]);
      if (r.isEmpty) {
        await db.delete('outbox', where: 'table_name = ? AND row_id = ?', whereArgs: [table, id]);
        continue;
      }
      final row = <String, Object?>{'id': id, for (final c in syncColumns[table]!) c: r.first[c]};
      if (table == 'sales') {
        row['items'] = await db.query('sale_items', columns: ['line_no', 'product_id', 'quantity', 'unit_price'], where: 'sale_id = ?', whereArgs: [id], orderBy: 'line_no');
      }
      changes.add({'table': table, 'row': row});
      stamps['$table/$id'] = q['queued_at']! as String;
    }
    return (changes: changes, stamps: stamps);
  }

  /// Removes delivered rows from the outbox (unless edited again meanwhile) and records refusals.
  Future<void> confirmPush({
    required List<({String table, String id})> accepted,
    required List<({String table, String id, String code, String reason})> rejected,
    required Map<String, String> stamps,
    Map<String, Map<String, dynamic>> cloudCopies = const {},
  }) async {
    await db.transaction((tx) async {
      Future<void> dequeue(String table, String id) => tx.delete('outbox',
          where: 'table_name = ? AND row_id = ? AND queued_at = ?', whereArgs: [table, id, stamps['$table/$id']]);
      for (final a in accepted) {
        await dequeue(a.table, a.id);
        await tx.delete('sync_issues', where: 'table_name = ? AND row_id = ?', whereArgs: [a.table, a.id]);
      }
      for (final r in rejected) {
        await dequeue(r.table, r.id);
        // The cloud refused an edit and sent its own copy: undo the local change.
        final copy = cloudCopies['${r.table}/${r.id}'];
        if (copy != null) await _applyRow(tx, r.table, copy, force: true);
        await tx.insert('sync_issues', {'table_name': r.table, 'row_id': r.id, 'code': r.code, 'message': r.reason, 'created_at': _now()},
            conflictAlgorithm: ConflictAlgorithm.replace);
      }
    });
    if (rejected.isNotEmpty) _changed(local: false);
  }

  /// Applies rows pulled from the cloud. Edits use last-write-wins on updated_at.
  Future<void> applyPull(Map<String, dynamic> changes) async {
    if (changes.isEmpty) return;
    await db.transaction((tx) async {
      for (final table in syncTables) {
        final rows = (changes[table] as List?)?.cast<Map<String, dynamic>>() ?? const [];
        for (final row in rows) {
          await _applyRow(tx, table, row);
        }
      }
    });
    _changed(local: false);
  }

  Future<void> _applyRow(Transaction tx, String table, Map<String, dynamic> row, {bool force = false}) async {
    final id = row['id'] as String;
    final values = <String, Object?>{for (final c in syncColumns[table]!) if (row.containsKey(c)) c: row[c]};
    if (table == 'users') values['is_owner'] = row['is_owner'] == true ? 1 : 0;
    final local = await tx.query(table, where: 'id = ?', whereArgs: [id]);

    if (local.isEmpty) {
      await tx.insert(table, {'id': id, ...values});
      if (table == 'sales') {
        for (final item in (row['items'] as List).cast<Map<String, dynamic>>()) {
          await tx.insert('sale_items', {'sale_id': id, ...item}, conflictAlgorithm: ConflictAlgorithm.ignore);
        }
      }
      return;
    }
    if (table == 'stock_adjustments') return; // history never changes
    final localTs = local.first['updated_at'] as String?;
    final incomingTs = row['updated_at'] as String?;
    if (!force && localTs != null && incomingTs != null && !DateTime.parse(incomingTs).isAfter(DateTime.parse(localTs))) return;
    final cols = _editable[table];
    await tx.update(table, cols == null ? values : {for (final c in cols) c: row[c]}, where: 'id = ?', whereArgs: [id]);
  }

  /// Wipes every local record (logout, or before restoring a shop onto this phone).
  Future<void> wipe() async {
    await db.transaction((tx) async {
      for (final t in dataTables) {
        await tx.delete(t);
      }
    });
    _changed(local: false);
  }

  /// Saves the shop and user received at login (restore onto a new phone).
  Future<void> saveSession({required Map<String, dynamic> shop, required Map<String, dynamic> user}) async {
    await db.transaction((tx) async {
      await _applyRow(tx, 'shops', shop);
      await _applyRow(tx, 'users', user);
    });
    _changed(local: false);
  }

  Future<void> close() async {
    await _changes.close();
    await db.close();
  }
}
