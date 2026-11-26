import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:sqflite/sqflite.dart';
import 'package:sqflite_common_ffi_web/sqflite_ffi_web.dart';

// Everything is saved on the phone first, so the app works with no internet.
//
// The local schema mirrors the cloud schema (server/db/migrations/001_schema.sql)
// and is in third normal form in the same way: a customer's balance, a product's
// stock and a sale's total are calculated by the views below, never stored.
//
// Two differences from the cloud:
//  * no shop_id columns: one phone holds one shop;
//  * no foreign-key constraints on synced tables: pages of a pull can arrive in
//    any order (a product edited after its first sale has a later revision than
//    that sale). The cloud enforces the references.

const _schemaV1 = <String>[
  '''CREATE TABLE shops (
    id TEXT PRIMARY KEY NOT NULL,
    shop_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    location TEXT,
    tax_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
    low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
    currency TEXT NOT NULL DEFAULT 'RWF',
    recovery_hash TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )''',
  '''CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','attendant')),
    is_owner INTEGER NOT NULL DEFAULT 0,
    pin_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  )''',
  '''CREATE TABLE products (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    barcode TEXT,
    unit_price INTEGER NOT NULL CHECK (unit_price > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  )''',
  'CREATE INDEX products_barcode ON products (barcode)',
  '''CREATE TABLE stock_adjustments (
    id TEXT PRIMARY KEY NOT NULL,
    product_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity <> 0),
    reason TEXT NOT NULL CHECK (reason IN ('opening','restock','correction','damaged')),
    created_at TEXT NOT NULL
  )''',
  'CREATE INDEX stock_adjustments_product ON stock_adjustments (product_id)',
  '''CREATE TABLE customers (
    id TEXT PRIMARY KEY NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    credit_limit INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    opening_balance INTEGER NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  )''',
  '''CREATE TABLE sales (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    customer_id TEXT,
    receipt_no TEXT NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','momo','credit')),
    tax_rate_bp INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    voided_at TEXT,
    CHECK (payment_method <> 'credit' OR customer_id IS NOT NULL)
  )''',
  'CREATE INDEX sales_created ON sales (created_at)',
  'CREATE INDEX sales_customer ON sales (customer_id)',
  '''CREATE TABLE sale_items (
    sale_id TEXT NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL CHECK (line_no > 0),
    product_id TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    PRIMARY KEY (sale_id, line_no)
  )''',
  'CREATE INDEX sale_items_product ON sale_items (product_id)',
  '''CREATE TABLE repayments (
    id TEXT PRIMARY KEY NOT NULL,
    customer_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (method IN ('cash','momo')),
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    voided_at TEXT
  )''',
  'CREATE INDEX repayments_customer ON repayments (customer_id)',

  // ── Derived values. Same formulas as the cloud views. ──
  '''CREATE VIEW sale_totals AS
    SELECT x.*, (x.subtotal * x.tax_rate_bp + 5000) / 10000 AS tax,
           x.subtotal + (x.subtotal * x.tax_rate_bp + 5000) / 10000 AS total
    FROM (SELECT s.id AS sale_id, s.customer_id, s.user_id, s.payment_method, s.tax_rate_bp,
                 s.created_at, s.voided_at, s.receipt_no,
                 IFNULL((SELECT SUM(i.unit_price * i.quantity) FROM sale_items i WHERE i.sale_id = s.id), 0) AS subtotal
          FROM sales s) x''',
  '''CREATE VIEW customer_balances AS
    SELECT c.id AS customer_id,
           c.opening_balance
             + IFNULL((SELECT SUM(t.total) FROM sale_totals t
                       WHERE t.customer_id = c.id AND t.payment_method = 'credit' AND t.voided_at IS NULL), 0)
             - IFNULL((SELECT SUM(r.amount) FROM repayments r
                       WHERE r.customer_id = c.id AND r.voided_at IS NULL), 0) AS balance
    FROM customers c''',
  '''CREATE VIEW product_stock AS
    SELECT p.id AS product_id,
           IFNULL((SELECT SUM(a.quantity) FROM stock_adjustments a WHERE a.product_id = p.id), 0)
             - IFNULL((SELECT SUM(i.quantity) FROM sale_items i JOIN sales s ON s.id = i.sale_id
                       WHERE i.product_id = p.id AND s.voided_at IS NULL), 0) AS stock_qty
    FROM products p''',

  // ── Local only ──
  // Records waiting to be sent to the cloud.
  '''CREATE TABLE outbox (
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    queued_at TEXT NOT NULL,
    PRIMARY KEY (table_name, row_id)
  )''',
  // Records the cloud refused (e.g. a credit sale over the limit made on two phones at once).
  '''CREATE TABLE sync_issues (
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    code TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (table_name, row_id)
  )''',
  'CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT)',
];

/// Ordered schema migrations; index + 1 is the database version.
const migrations = <List<String>>[_schemaV1];

/// Every table that holds shop data (wiped on logout).
const dataTables = [
  'shops', 'users', 'products', 'stock_adjustments', 'customers', 'sales', 'sale_items', 'repayments',
  'outbox', 'sync_issues', 'meta',
];

/// [singleInstance] false gives every call its own database (tests simulate several phones in memory).
Future<Database> openShopDatabase({DatabaseFactory? factory, String? path, bool singleInstance = true}) async {
  // In a browser, SQLite runs as WebAssembly and stores the database in IndexedDB.
  final f = factory ?? (kIsWeb ? databaseFactoryFfiWeb : databaseFactory);
  final dbPath = path ?? (kIsWeb ? 'isoko_pos.db' : '${await f.getDatabasesPath()}/isoko_pos.db');
  return f.openDatabase(
    dbPath,
    options: OpenDatabaseOptions(
      version: migrations.length,
      singleInstance: singleInstance,
      onConfigure: (db) => db.execute('PRAGMA foreign_keys = ON'),
      onCreate: (db, version) async {
        for (final m in migrations) {
          for (final sql in m) {
            await db.execute(sql);
          }
        }
      },
      onUpgrade: (db, from, to) async {
        for (var v = from; v < to; v++) {
          for (final sql in migrations[v]) {
            await db.execute(sql);
          }
        }
      },
    ),
  );
}
