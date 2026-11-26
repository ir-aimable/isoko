import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDb, getMeta, transaction } from './database';
import { hashPin, newRecoveryCode } from './pin';
import { notifyLocalChange } from './events';
import type {
  Customer,
  CustomerWithDebt,
  Merchant,
  PaymentMethod,
  Product,
  Repayment,
  RepaymentMethod,
  Role,
  Sale,
  SaleItem,
  SaleWithMeta,
  SyncTable,
  User,
} from './types';
import type { CartLine, CartTotals } from '../logic/cart';
import { makeReceiptNo } from '../logic/cart';
import { translate } from '../i18n';
import { normalizePhone } from '../logic/phone';

const now = () => new Date().toISOString();
const uuid = () => Crypto.randomUUID();

async function enqueue(db: SQLiteDatabase, table: SyncTable, id: string) {
  await db.runAsync(
    `INSERT INTO outbox (table_name, row_id, queued_at) VALUES (?, ?, ?)
     ON CONFLICT(table_name, row_id) DO UPDATE SET queued_at = excluded.queued_at`,
    [table, id, now()],
  );
}

// ───────────────────────── Merchant ─────────────────────────

export async function getMerchant(): Promise<Merchant | null> {
  return getDb().getFirstAsync<Merchant>('SELECT * FROM merchants LIMIT 1');
}

export interface NewShopInput {
  shopName: string;
  ownerName: string;
  phone: string;
  location: string;
  pin: string;
}

// FR-01: register a shop account protected by a 4-digit PIN.
// Also creates the owner's first recovery code (FR-15), returned once for display.
export async function createShop(
  input: NewShopInput,
): Promise<{ merchant: Merchant; admin: User; recoveryCode: string }> {
  const db = getDb();
  const ts = now();
  const recovery = await newRecoveryCode();
  const merchant: Merchant = {
    id: uuid(),
    shop_name: input.shopName.trim(),
    owner_name: input.ownerName.trim(),
    phone: normalizePhone(input.phone) ?? input.phone.trim(),
    location: input.location.trim() || null,
    tax_rate: 0,
    low_stock_threshold: 5,
    currency: 'RWF',
    recovery_hash: recovery.hash,
    created_at: ts,
    updated_at: ts,
  };
  const admin: User = {
    id: uuid(),
    name: input.ownerName.trim(),
    role: 'admin',
    pin_hash: await hashPin(input.pin),
    updated_at: ts,
    deleted_at: null,
  };
  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO merchants (id, shop_name, owner_name, phone, location, tax_rate, low_stock_threshold, currency, recovery_hash, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [merchant.id, merchant.shop_name, merchant.owner_name, merchant.phone, merchant.location,
        merchant.tax_rate, merchant.low_stock_threshold, merchant.currency, merchant.recovery_hash, ts, ts],
    );
    await db.runAsync(
      'INSERT INTO users (id, name, role, pin_hash, updated_at) VALUES (?,?,?,?,?)',
      [admin.id, admin.name, admin.role, admin.pin_hash, ts],
    );
    // Merchant + admin are created on the server by /auth/register, not by push.
  });
  return { merchant, admin, recoveryCode: recovery.code };
}

// ───────────────────────── Recovery code / PIN reset (FR-15) ─────────────────────────

/** Replaces the owner's recovery code. The old one stops working. Returns the new code (show once). */
export async function createRecoveryCode(): Promise<string> {
  const db = getDb();
  const m = await getMerchant();
  if (!m) throw new Error(translate('errors.noShop'));
  const recovery = await newRecoveryCode();
  await transaction(async () => {
    await db.runAsync('UPDATE merchants SET recovery_hash=?, updated_at=? WHERE id=?', [recovery.hash, now(), m.id]);
    await enqueue(db, 'merchants', m.id);
  });
  notifyLocalChange();
  return recovery.code;
}

/**
 * Saves a new PIN for an admin plus the next recovery code.
 * `queue` = also send these changes to the cloud (offline reset). After a cloud
 * reset the server already has them, so they are only written locally.
 */
export async function applyPinReset(input: {
  userId: string;
  pinHash: string;
  recoveryHash: string;
  queue: boolean;
}): Promise<void> {
  const db = getDb();
  const m = await getMerchant();
  if (!m) throw new Error(translate('errors.noShop'));
  const ts = now();
  await transaction(async () => {
    await db.runAsync('UPDATE users SET pin_hash=?, updated_at=? WHERE id=?', [input.pinHash, ts, input.userId]);
    await db.runAsync('UPDATE merchants SET recovery_hash=?, updated_at=? WHERE id=?', [input.recoveryHash, ts, m.id]);
    if (input.queue) {
      await enqueue(db, 'users', input.userId);
      await enqueue(db, 'merchants', m.id);
    }
  });
  notifyLocalChange();
}

export async function updateMerchant(
  patch: Partial<Pick<Merchant, 'shop_name' | 'owner_name' | 'phone' | 'location' | 'tax_rate' | 'low_stock_threshold'>>,
): Promise<void> {
  const db = getDb();
  const m = await getMerchant();
  if (!m) return;
  const newPhone = patch.phone !== undefined ? normalizePhone(patch.phone) : undefined;
  if (patch.phone !== undefined && newPhone !== m.phone) {
    // The number is the shop's cloud login; it can only change before the first backup.
    if ((await getMeta('cloud_registered')) === '1') {
      throw new Error(translate('errors.phoneLocked'));
    }
    if (!newPhone) throw new Error(translate('errors.phoneInvalid'));
    patch = { ...patch, phone: newPhone };
  } else if (patch.phone !== undefined) {
    patch = { ...patch, phone: m.phone }; // same number, different spelling
  }
  const next = { ...m, ...patch, updated_at: now() };
  await transaction(async () => {
    await db.runAsync(
      `UPDATE merchants SET shop_name=?, owner_name=?, phone=?, location=?, tax_rate=?, low_stock_threshold=?, updated_at=? WHERE id=?`,
      [next.shop_name, next.owner_name, next.phone, next.location, next.tax_rate, next.low_stock_threshold, next.updated_at, m.id],
    );
    await enqueue(db, 'merchants', m.id);
  });
  notifyLocalChange();
}

// ───────────────────────── Users / staff ─────────────────────────

export async function listUsers(): Promise<User[]> {
  return getDb().getAllAsync<User>(
    "SELECT * FROM users WHERE deleted_at IS NULL ORDER BY role = 'admin' DESC, name COLLATE NOCASE",
  );
}

export async function getUser(id: string): Promise<User | null> {
  return getDb().getFirstAsync<User>('SELECT * FROM users WHERE id = ?', [id]);
}

export async function saveUser(input: { id?: string; name: string; role: Role; pin?: string }): Promise<string> {
  const db = getDb();
  const ts = now();
  const id = input.id ?? uuid();
  const existing = input.id ? await getUser(input.id) : null;
  const pinHash = input.pin ? await hashPin(input.pin) : existing?.pin_hash;
  if (!pinHash) throw new Error(translate('errors.pinRequired'));
  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO users (id, name, role, pin_hash, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, role=excluded.role, pin_hash=excluded.pin_hash, updated_at=excluded.updated_at`,
      [id, input.name.trim(), input.role, pinHash, ts],
    );
    await enqueue(db, 'users', id);
  });
  notifyLocalChange();
  return id;
}

export async function deleteUser(id: string): Promise<void> {
  const db = getDb();
  const ts = now();
  await transaction(async () => {
    await db.runAsync('UPDATE users SET deleted_at=?, updated_at=? WHERE id=?', [ts, ts, id]);
    await enqueue(db, 'users', id);
  });
  notifyLocalChange();
}

// ───────────────────────── Products ─────────────────────────

export async function listProducts(search = ''): Promise<Product[]> {
  const q = `%${search.trim()}%`;
  return getDb().getAllAsync<Product>(
    `SELECT * FROM products WHERE deleted_at IS NULL AND (name LIKE ? OR IFNULL(barcode,'') LIKE ?)
     ORDER BY name COLLATE NOCASE`,
    [q, q],
  );
}

export async function getProduct(id: string): Promise<Product | null> {
  return getDb().getFirstAsync<Product>('SELECT * FROM products WHERE id = ?', [id]);
}

export async function findProductByBarcode(barcode: string): Promise<Product | null> {
  return getDb().getFirstAsync<Product>(
    'SELECT * FROM products WHERE barcode = ? AND deleted_at IS NULL LIMIT 1',
    [barcode.trim()],
  );
}

export interface ProductInput {
  id?: string;
  name: string;
  barcode: string | null;
  price: number;
  stock_qty: number;
}

// FR-03: add / edit products.
export async function saveProduct(input: ProductInput): Promise<string> {
  const db = getDb();
  const id = input.id ?? uuid();
  const ts = now();
  const barcode = input.barcode?.trim() || null;
  if (barcode) {
    const clash = await db.getFirstAsync<{ id: string; name: string }>(
      'SELECT id, name FROM products WHERE barcode = ? AND id != ? AND deleted_at IS NULL',
      [barcode, id],
    );
    if (clash) throw new Error(translate('errors.barcodeUsed', { name: clash.name }));
  }
  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO products (id, name, barcode, price, stock_qty, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, barcode=excluded.barcode, price=excluded.price,
         stock_qty=excluded.stock_qty, updated_at=excluded.updated_at`,
      [id, input.name.trim(), barcode, input.price, input.stock_qty, ts],
    );
    await enqueue(db, 'products', id);
  });
  notifyLocalChange();
  return id;
}

// FR-03: delete (soft delete so the deletion syncs to other devices).
export async function deleteProduct(id: string): Promise<void> {
  const db = getDb();
  const ts = now();
  await transaction(async () => {
    await db.runAsync('UPDATE products SET deleted_at=?, updated_at=? WHERE id=?', [ts, ts, id]);
    await enqueue(db, 'products', id);
  });
  notifyLocalChange();
}

export async function lowStockProducts(threshold: number): Promise<Product[]> {
  return getDb().getAllAsync<Product>(
    'SELECT * FROM products WHERE deleted_at IS NULL AND stock_qty <= ? ORDER BY stock_qty, name COLLATE NOCASE',
    [threshold],
  );
}

// ───────────────────────── Customers ─────────────────────────

const CUSTOMER_DEBT_SELECT = `
  SELECT c.*,
    c.opening_balance
      + IFNULL((SELECT SUM(s.total) FROM sales s
                WHERE s.customer_id = c.id AND s.payment_method = 'credit' AND s.deleted_at IS NULL), 0)
      - IFNULL((SELECT SUM(r.amount) FROM repayments r
                WHERE r.customer_id = c.id AND r.deleted_at IS NULL), 0) AS current_debt
  FROM customers c
  WHERE c.deleted_at IS NULL`;

export async function listCustomers(search = '', onlyOwing = false): Promise<CustomerWithDebt[]> {
  const q = `%${search.trim()}%`;
  // Numbers are stored as +2507…, so "0788" should still find "+250788…".
  // Only for digit searches of 3+ digits, so "2" or "Stall 2" doesn't match every +250 number.
  const digits = /[a-z]/i.test(search) ? '' : search.replace(/\D/g, '').replace(/^0/, '');
  const phoneQ = digits.length >= 3 ? `%${digits}%` : q;
  return getDb().getAllAsync<CustomerWithDebt>(
    `SELECT * FROM (${CUSTOMER_DEBT_SELECT} AND (c.name LIKE ? OR IFNULL(c.phone,'') LIKE ? OR IFNULL(c.phone,'') LIKE ?))
     ${onlyOwing ? 'WHERE current_debt > 0' : ''}
     ORDER BY current_debt DESC, name COLLATE NOCASE`,
    [q, q, phoneQ],
  );
}

export async function getCustomer(id: string): Promise<CustomerWithDebt | null> {
  return getDb().getFirstAsync<CustomerWithDebt>(`${CUSTOMER_DEBT_SELECT} AND c.id = ?`, [id]);
}

export interface CustomerInput {
  id?: string;
  name: string;
  phone: string | null;
  credit_ceiling: number;
  opening_balance: number;
}

// FR-07: register credit customers and set a credit limit.
export async function saveCustomer(input: CustomerInput): Promise<string> {
  const db = getDb();
  const id = input.id ?? uuid();
  const ts = now();
  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO customers (id, name, phone, credit_ceiling, opening_balance, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, phone=excluded.phone, credit_ceiling=excluded.credit_ceiling,
         opening_balance=excluded.opening_balance, updated_at=excluded.updated_at`,
      [id, input.name.trim(), input.phone ? normalizePhone(input.phone) ?? input.phone.trim() : null, input.credit_ceiling, input.opening_balance, ts],
    );
    await enqueue(db, 'customers', id);
  });
  notifyLocalChange();
  return id;
}

export async function deleteCustomer(id: string): Promise<void> {
  const db = getDb();
  const ts = now();
  await transaction(async () => {
    await db.runAsync('UPDATE customers SET deleted_at=?, updated_at=? WHERE id=?', [ts, ts, id]);
    await enqueue(db, 'customers', id);
  });
  notifyLocalChange();
}

export type LedgerEntry =
  | { kind: 'sale'; id: string; amount: number; created_at: string; label: string }
  | { kind: 'repayment'; id: string; amount: number; created_at: string; label: string };

export async function customerLedger(customerId: string): Promise<LedgerEntry[]> {
  return getDb().getAllAsync<LedgerEntry>(
    `SELECT 'sale' AS kind, id, total AS amount, created_at, receipt_no AS label
       FROM sales WHERE customer_id = ? AND payment_method = 'credit' AND deleted_at IS NULL
     UNION ALL
     SELECT 'repayment' AS kind, id, amount, created_at,
            method AS label -- 'cash' | 'momo', translated on screen
       FROM repayments WHERE customer_id = ? AND deleted_at IS NULL
     ORDER BY created_at DESC`,
    [customerId, customerId],
  );
}

// ───────────────────────── Sales ─────────────────────────

export interface NewSaleInput {
  lines: CartLine[];
  totals: CartTotals;
  paymentMethod: PaymentMethod;
  customerId: string | null;
  userId: string;
}

export interface SaleResult {
  saleId: string;
  lowStock: Product[];
}

// FR-06 / FR-11: save the sale, its lines and reduce stock in one transaction.
export async function createSale(input: NewSaleInput, lowStockThreshold: number): Promise<SaleResult> {
  const db = getDb();
  const ts = now();
  const saleId = uuid();
  if (input.paymentMethod === 'credit' && !input.customerId) {
    throw new Error(translate('errors.pickCustomer'));
  }

  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO sales (id, user_id, customer_id, receipt_no, subtotal, tax, total, payment_method, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [saleId, input.userId, input.customerId, makeReceiptNo(), input.totals.subtotal, input.totals.tax,
        input.totals.total, input.paymentMethod, ts, ts],
    );
    await enqueue(db, 'sales', saleId);

    for (const line of input.lines) {
      const itemId = uuid();
      await db.runAsync(
        `INSERT INTO sale_items (id, sale_id, product_id, product_name, unit_price, quantity, line_total, updated_at)
         VALUES (?,?,?,?,?,?,?,?)`,
        [itemId, saleId, line.productId, line.name, line.unitPrice, line.quantity, line.unitPrice * line.quantity, ts],
      );
      await enqueue(db, 'sale_items', itemId);
      // Local stock only. The server applies the same reduction when the sale
      // line arrives, so the product row itself is not queued.
      await db.runAsync('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', [line.quantity, line.productId]);
    }
  });

  const ids = input.lines.map((l) => l.productId);
  const placeholders = ids.map(() => '?').join(',');
  const lowStock = await db.getAllAsync<Product>(
    `SELECT * FROM products WHERE id IN (${placeholders}) AND stock_qty <= ? ORDER BY stock_qty`,
    [...ids, lowStockThreshold],
  );
  notifyLocalChange();
  return { saleId, lowStock };
}

export async function getSale(id: string): Promise<{ sale: SaleWithMeta; items: SaleItem[] } | null> {
  const db = getDb();
  const sale = await db.getFirstAsync<SaleWithMeta>(
    `SELECT s.*, c.name AS customer_name, u.name AS user_name,
            (SELECT SUM(quantity) FROM sale_items WHERE sale_id = s.id) AS item_count
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN users u ON u.id = s.user_id
     WHERE s.id = ?`,
    [id],
  );
  if (!sale) return null;
  const items = await db.getAllAsync<SaleItem>(
    'SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL ORDER BY rowid',
    [id],
  );
  return { sale, items };
}

export async function listSales(fromIso: string, toIso: string, limit = 200): Promise<SaleWithMeta[]> {
  return getDb().getAllAsync<SaleWithMeta>(
    `SELECT s.*, c.name AS customer_name, u.name AS user_name,
            (SELECT SUM(quantity) FROM sale_items WHERE sale_id = s.id) AS item_count
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN users u ON u.id = s.user_id
     WHERE s.deleted_at IS NULL AND s.created_at >= ? AND s.created_at < ?
     ORDER BY s.created_at DESC LIMIT ?`,
    [fromIso, toIso, limit],
  );
}

// ───────────────────────── Repayments ─────────────────────────

// FR-09: record a repayment; the outstanding balance updates automatically
// because debt is derived from sales and repayments.
export async function createRepayment(input: {
  customerId: string;
  userId: string;
  amount: number;
  method: RepaymentMethod;
  note: string | null;
}): Promise<string> {
  const db = getDb();
  const id = uuid();
  const ts = now();
  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO repayments (id, customer_id, user_id, amount, method, note, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, input.customerId, input.userId, input.amount, input.method, input.note?.trim() || null, ts, ts],
    );
    await enqueue(db, 'repayments', id);
  });
  notifyLocalChange();
  return id;
}

export async function getRepayment(id: string): Promise<Repayment | null> {
  return getDb().getFirstAsync<Repayment>('SELECT * FROM repayments WHERE id = ?', [id]);
}

// ───────────────────────── Reports (FR-14) ─────────────────────────

export interface SalesSummary {
  sales_count: number;
  total: number;
  cash: number;
  momo: number;
  credit: number;
  tax: number;
}

export async function salesSummary(fromIso: string, toIso: string): Promise<SalesSummary> {
  const row = await getDb().getFirstAsync<SalesSummary>(
    `SELECT COUNT(*) AS sales_count,
            IFNULL(SUM(total),0) AS total,
            IFNULL(SUM(CASE WHEN payment_method='cash' THEN total END),0) AS cash,
            IFNULL(SUM(CASE WHEN payment_method='momo' THEN total END),0) AS momo,
            IFNULL(SUM(CASE WHEN payment_method='credit' THEN total END),0) AS credit,
            IFNULL(SUM(tax),0) AS tax
     FROM sales WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?`,
    [fromIso, toIso],
  );
  return row ?? { sales_count: 0, total: 0, cash: 0, momo: 0, credit: 0, tax: 0 };
}

export async function repaymentsTotal(fromIso: string, toIso: string): Promise<number> {
  const row = await getDb().getFirstAsync<{ total: number }>(
    'SELECT IFNULL(SUM(amount),0) AS total FROM repayments WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?',
    [fromIso, toIso],
  );
  return row?.total ?? 0;
}

export interface TopProduct {
  product_name: string;
  quantity: number;
  revenue: number;
}

export async function topProducts(fromIso: string, toIso: string, limit = 5): Promise<TopProduct[]> {
  return getDb().getAllAsync<TopProduct>(
    `SELECT i.product_name, SUM(i.quantity) AS quantity, SUM(i.line_total) AS revenue
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.deleted_at IS NULL AND i.deleted_at IS NULL AND s.created_at >= ? AND s.created_at < ?
     GROUP BY i.product_name ORDER BY revenue DESC LIMIT ?`,
    [fromIso, toIso, limit],
  );
}

export interface DailyTotal {
  day: string; // YYYY-MM-DD local
  total: number;
  sales_count: number;
}

export async function dailyTotals(fromIso: string, toIso: string): Promise<DailyTotal[]> {
  return getDb().getAllAsync<DailyTotal>(
    `SELECT date(created_at, 'localtime') AS day, SUM(total) AS total, COUNT(*) AS sales_count
     FROM sales WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?
     GROUP BY day ORDER BY day`,
    [fromIso, toIso],
  );
}

export async function outstandingTotal(): Promise<{ total: number; count: number }> {
  const row = await getDb().getFirstAsync<{ total: number; count: number }>(
    `SELECT IFNULL(SUM(current_debt),0) AS total, COUNT(*) AS count
     FROM (${CUSTOMER_DEBT_SELECT}) WHERE current_debt > 0`,
  );
  return row ?? { total: 0, count: 0 };
}

export async function pendingSyncCount(): Promise<number> {
  const row = await getDb().getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM outbox');
  return row?.n ?? 0;
}

export type { Sale };
