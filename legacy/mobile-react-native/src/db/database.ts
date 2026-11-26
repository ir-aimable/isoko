import * as SQLite from 'expo-sqlite';
import { normalizePhone } from '../logic/phone';

// FR-12: every record lives in on-device SQLite first; the app works fully offline.

let db: SQLite.SQLiteDatabase | null = null;

const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS merchants (
    id TEXT PRIMARY KEY NOT NULL,
    shop_name TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    location TEXT,
    tax_rate REAL NOT NULL DEFAULT 0,
    low_stock_threshold INTEGER NOT NULL DEFAULT 5,
    currency TEXT NOT NULL DEFAULT 'RWF',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','attendant')),
    pin_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    barcode TEXT,
    price REAL NOT NULL,
    stock_qty INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS products_barcode_idx ON products (barcode);

  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    credit_ceiling REAL NOT NULL DEFAULT 0,
    opening_balance REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT,
    customer_id TEXT,
    receipt_no TEXT NOT NULL,
    subtotal REAL NOT NULL,
    tax REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','momo','credit')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS sales_created_idx ON sales (created_at);
  CREATE INDEX IF NOT EXISTS sales_customer_idx ON sales (customer_id);

  CREATE TABLE IF NOT EXISTS sale_items (
    id TEXT PRIMARY KEY NOT NULL,
    sale_id TEXT NOT NULL,
    product_id TEXT,
    product_name TEXT NOT NULL,
    unit_price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    line_total REAL NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS sale_items_sale_idx ON sale_items (sale_id);

  CREATE TABLE IF NOT EXISTS repayments (
    id TEXT PRIMARY KEY NOT NULL,
    customer_id TEXT NOT NULL,
    user_id TEXT,
    amount REAL NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('cash','momo')),
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS repayments_customer_idx ON repayments (customer_id);

  -- Records waiting to be pushed to the cloud (FR-13).
  CREATE TABLE IF NOT EXISTS outbox (
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    queued_at TEXT NOT NULL,
    PRIMARY KEY (table_name, row_id)
  );

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT
  );
  `,
  // v2: owner recovery code (hash only), for "Forgot PIN".
  `
  ALTER TABLE merchants ADD COLUMN recovery_hash TEXT;
  `,
  // v3: phone numbers stored in one spelling (+2507…); done in code below.
  `SELECT 1;`,
];

/** v3: rewrite saved shop and customer numbers as +2507… (local only; the cloud does its own). */
export async function normalizeStoredPhones(database: SQLite.SQLiteDatabase) {
  for (const table of ['merchants', 'customers'] as const) {
    const rows = await database.getAllAsync<{ id: string; phone: string | null }>(
      `SELECT id, phone FROM ${table} WHERE phone IS NOT NULL AND phone != ''`,
    );
    for (const r of rows) {
      const normalized = normalizePhone(r.phone);
      if (normalized && normalized !== r.phone) {
        await database.runAsync(`UPDATE ${table} SET phone = ? WHERE id = ?`, [normalized, r.id]);
      }
    }
  }
}

export async function initDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  const opened = await SQLite.openDatabaseAsync('mpos.db');
  await opened.execAsync('PRAGMA journal_mode = WAL;');

  const row = await opened.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    await opened.execAsync(MIGRATIONS[version]);
    version += 1;
    if (version === 3) await normalizeStoredPhones(opened);
    await opened.execAsync(`PRAGMA user_version = ${version}`);
  }
  db = opened;
  return db;
}

export function getDb(): SQLite.SQLiteDatabase {
  if (!db) throw new Error('Database not initialised. Call initDatabase() first.');
  return db;
}

// expo-sqlite's withTransactionAsync is not exclusive: if a background sync is
// mid-transaction and the cashier completes a sale, the second BEGIN fails with
// "cannot start a transaction within a transaction". Queue them instead.
let txQueue: Promise<unknown> = Promise.resolve();

export function transaction(task: () => Promise<void>): Promise<void> {
  const run = txQueue.then(() => getDb().withTransactionAsync(task));
  txQueue = run.catch(() => undefined);
  return run;
}

export async function getMeta(key: string): Promise<string | null> {
  const row = await getDb().getFirstAsync<{ value: string | null }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string | null): Promise<void> {
  await getDb().runAsync(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

/** Wipe every local record (used when the device is reset). */
export async function resetDatabase(): Promise<void> {
  // Queued like any other transaction, so it can't interleave with a sale or a sync.
  await transaction(async () => {
    await getDb().execAsync(`
      DELETE FROM merchants; DELETE FROM users; DELETE FROM products; DELETE FROM customers;
      DELETE FROM sales; DELETE FROM sale_items; DELETE FROM repayments;
      DELETE FROM outbox; DELETE FROM meta;
    `);
  });
}
