// Plain data classes for rows read from the local database.

typedef DbRow = Map<String, Object?>;

enum Role { admin, attendant }

enum PaymentMethod { cash, momo, credit }

enum RepaymentMethod { cash, momo }

enum StockReason { opening, restock, correction, damaged }

T _enum<T extends Enum>(List<T> values, Object? name) => values.firstWhere((v) => v.name == name);

class Shop {
  Shop({
    required this.id,
    required this.shopName,
    required this.phone,
    required this.location,
    required this.taxRateBp,
    required this.lowStockThreshold,
    required this.currency,
    required this.recoveryHash,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Shop.fromRow(DbRow r) => Shop(
        id: r['id']! as String,
        shopName: r['shop_name']! as String,
        phone: r['phone']! as String,
        location: r['location'] as String?,
        taxRateBp: r['tax_rate_bp']! as int,
        lowStockThreshold: r['low_stock_threshold']! as int,
        currency: r['currency']! as String,
        recoveryHash: r['recovery_hash'] as String?,
        createdAt: r['created_at']! as String,
        updatedAt: r['updated_at']! as String,
      );

  final String id;
  final String shopName;
  final String phone;
  final String? location;
  final int taxRateBp;
  final int lowStockThreshold;
  final String currency;
  final String? recoveryHash;
  final String createdAt;
  final String updatedAt;
}

class User {
  User({
    required this.id,
    required this.fullName,
    required this.role,
    required this.isOwner,
    required this.pinHash,
    required this.deletedAt,
  });

  factory User.fromRow(DbRow r) => User(
        id: r['id']! as String,
        fullName: r['full_name']! as String,
        role: _enum(Role.values, r['role']),
        isOwner: r['is_owner'] == 1,
        pinHash: r['pin_hash']! as String,
        deletedAt: r['deleted_at'] as String?,
      );

  final String id;
  final String fullName;
  final Role role;
  final bool isOwner;
  final String pinHash;
  final String? deletedAt;

  bool get isAdmin => role == Role.admin;
}

class Product {
  Product({required this.id, required this.name, required this.barcode, required this.unitPrice, required this.stock});

  factory Product.fromRow(DbRow r) => Product(
        id: r['id']! as String,
        name: r['name']! as String,
        barcode: r['barcode'] as String?,
        unitPrice: r['unit_price']! as int,
        stock: (r['stock_qty'] as int?) ?? 0,
      );

  final String id;
  final String name;
  final String? barcode;
  final int unitPrice;

  /// Derived: stock adjustments minus units sold.
  final int stock;
}

class Customer {
  Customer({
    required this.id,
    required this.fullName,
    required this.phone,
    required this.creditLimit,
    required this.openingBalance,
    required this.balance,
  });

  factory Customer.fromRow(DbRow r) => Customer(
        id: r['id']! as String,
        fullName: r['full_name']! as String,
        phone: r['phone'] as String?,
        creditLimit: r['credit_limit']! as int,
        openingBalance: r['opening_balance']! as int,
        balance: (r['balance'] as int?) ?? 0,
      );

  final String id;
  final String fullName;
  final String? phone;
  final int creditLimit;
  final int openingBalance;

  /// Derived: opening balance + credit sales − repayments.
  final int balance;

  int get available => creditLimit - balance > 0 ? creditLimit - balance : 0;
}

class SaleSummary {
  SaleSummary({
    required this.id,
    required this.receiptNo,
    required this.paymentMethod,
    required this.total,
    required this.createdAt,
    required this.voidedAt,
    required this.customerName,
    required this.userName,
    required this.itemCount,
  });

  factory SaleSummary.fromRow(DbRow r) => SaleSummary(
        id: r['sale_id']! as String,
        receiptNo: r['receipt_no']! as String,
        paymentMethod: _enum(PaymentMethod.values, r['payment_method']),
        total: r['total']! as int,
        createdAt: r['created_at']! as String,
        voidedAt: r['voided_at'] as String?,
        customerName: r['customer_name'] as String?,
        userName: r['user_name'] as String?,
        itemCount: (r['item_count'] as int?) ?? 0,
      );

  final String id;
  final String receiptNo;
  final PaymentMethod paymentMethod;
  final int total;
  final String createdAt;
  final String? voidedAt;
  final String? customerName;
  final String? userName;
  final int itemCount;
}

class SaleItemView {
  SaleItemView({required this.productName, required this.quantity, required this.unitPrice});
  final String productName;
  final int quantity;
  final int unitPrice;
  int get lineTotal => quantity * unitPrice;
}

class SaleDetail {
  SaleDetail({
    required this.id,
    required this.receiptNo,
    required this.paymentMethod,
    required this.taxRateBp,
    required this.subtotal,
    required this.tax,
    required this.total,
    required this.createdAt,
    required this.voidedAt,
    required this.customerId,
    required this.customerName,
    required this.userName,
    required this.items,
  });

  final String id;
  final String receiptNo;
  final PaymentMethod paymentMethod;
  final int taxRateBp;
  final int subtotal;
  final int tax;
  final int total;
  final String createdAt;
  final String? voidedAt;
  final String? customerId;
  final String? customerName;
  final String? userName;
  final List<SaleItemView> items;
}

enum LedgerKind { sale, repayment }

class LedgerEntry {
  LedgerEntry({required this.kind, required this.id, required this.amount, required this.createdAt, required this.label});

  factory LedgerEntry.fromRow(DbRow r) => LedgerEntry(
        kind: _enum(LedgerKind.values, r['kind']),
        id: r['id']! as String,
        amount: r['amount']! as int,
        createdAt: r['created_at']! as String,
        label: r['label']! as String,
      );

  final LedgerKind kind;
  final String id;
  final int amount;
  final String createdAt;

  /// Receipt number for a sale; 'cash' / 'momo' for a repayment.
  final String label;
}

class SyncIssue {
  SyncIssue({required this.table, required this.rowId, required this.code, required this.message, required this.createdAt});

  factory SyncIssue.fromRow(DbRow r) => SyncIssue(
        table: r['table_name']! as String,
        rowId: r['row_id']! as String,
        code: r['code']! as String,
        message: r['message']! as String,
        createdAt: r['created_at']! as String,
      );

  final String table;
  final String rowId;
  final String code;
  final String message;
  final String createdAt;
}

class PeriodReport {
  PeriodReport({
    required this.salesCount,
    required this.total,
    required this.byMethod,
    required this.repayments,
    required this.perDay,
    required this.topProducts,
  });

  final int salesCount;
  final int total;
  final Map<PaymentMethod, int> byMethod;
  final int repayments;

  /// yyyy-MM-dd (local time) -> total sold that day.
  final Map<String, int> perDay;
  final List<TopProduct> topProducts;
}

class TopProduct {
  TopProduct({required this.name, required this.quantity, required this.revenue});
  final String name;
  final int quantity;
  final int revenue;
}
