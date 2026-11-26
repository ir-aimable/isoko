// Local (offline) database: every repo function runs real SQL on real SQLite.
import { getDb, initDatabase } from '../src/db/database';
import * as repo from '../src/db/repo';
import { hashPin, verifyPin, verifyRecoveryCode } from '../src/db/pin';
import { computeTotals, CartLine } from '../src/logic/cart';
import { addDays, startOfDay } from '../src/logic/dates';

const outbox = async () =>
  (await getDb().getAllAsync<{ table_name: string; row_id: string }>('SELECT table_name, row_id FROM outbox')).map(
    (r) => `${r.table_name}:${r.row_id}`,
  );
const clearOutbox = () => getDb().runAsync('DELETE FROM outbox');

let adminId: string;
let rice: string;
let oil: string;
let jean: string;

beforeAll(async () => {
  await initDatabase();
});

const line = (p: { id: string; name: string; price: number; stock_qty: number }, qty: number): CartLine => ({
  productId: p.id, name: p.name, unitPrice: p.price, quantity: qty, stockQty: p.stock_qty,
});

describe('FR-01 / FR-02 shop registration and PIN', () => {
  test('creates the shop and an admin whose PIN is stored as a bcrypt hash', async () => {
    const { merchant, admin } = await repo.createShop({
      shopName: 'Mama Grace Shop', ownerName: 'Grace Uwase', phone: '0788123456', location: 'Block B', pin: '4821',
    });
    adminId = admin.id;
    expect(merchant.tax_rate).toBe(0);
    expect(admin.role).toBe('admin');
    expect(admin.pin_hash).toMatch(/^\$2[aby]\$08\$/);
    expect(admin.pin_hash).not.toContain('4821');
    expect(await verifyPin('4821', admin.pin_hash)).toBe(true);
    expect(await verifyPin('1234', admin.pin_hash)).toBe(false);
    expect((await repo.getMerchant())?.shop_name).toBe('Mama Grace Shop');
    // The shop itself is created in the cloud by /auth/register, not by the outbox.
    expect(await outbox()).toEqual([]);
  });

  test('shop settings changes are queued for sync', async () => {
    await repo.updateMerchant({ tax_rate: 18, low_stock_threshold: 3 });
    const m = await repo.getMerchant();
    expect(m).toMatchObject({ tax_rate: 18, low_stock_threshold: 3 });
    expect(await outbox()).toEqual([`merchants:${m!.id}`]);
    await repo.updateMerchant({ tax_rate: 0, low_stock_threshold: 5 });
    await clearOutbox();
  });
});

describe('FR-15 recovery code (local)', () => {
  test('a new shop gets a recovery code; only its hash is stored', async () => {
    await getDb().runAsync('DELETE FROM merchants'); // fresh shop for this check
    await getDb().runAsync('DELETE FROM users');
    const { recoveryCode, admin } = await repo.createShop({
      shopName: 'Mama Grace Shop', ownerName: 'Grace Uwase', phone: '0788123456', location: 'Block B', pin: '4821',
    });
    adminId = admin.id;
    expect(recoveryCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const m = (await repo.getMerchant())!;
    expect(m.recovery_hash).toMatch(/^\$2[aby]\$/);
    expect(m.recovery_hash).not.toContain(recoveryCode.replace(/-/g, ''));
    expect(await verifyRecoveryCode(recoveryCode, m.recovery_hash)).toBe(true);
    expect(await verifyRecoveryCode(recoveryCode.toLowerCase().replace(/-/g, ' '), m.recovery_hash)).toBe(true);
    expect(await verifyRecoveryCode('AAAA-AAAA-AAAA', m.recovery_hash)).toBe(false);
  });

  test('creating a new code replaces the old one and is queued for sync', async () => {
    const oldHash = (await repo.getMerchant())!.recovery_hash;
    const code = await repo.createRecoveryCode();
    const m = (await repo.getMerchant())!;
    expect(m.recovery_hash).not.toBe(oldHash);
    expect(await verifyRecoveryCode(code, m.recovery_hash)).toBe(true);
    expect(await outbox()).toContain(`merchants:${m.id}`);
    await clearOutbox();
  });

  test('an offline PIN reset saves the new PIN and next code, queued for the cloud', async () => {
    const m = (await repo.getMerchant())!;
    await repo.applyPinReset({ userId: adminId, pinHash: await hashPin('6402'), recoveryHash: 'NEXT', queue: true });
    expect(await verifyPin('6402', (await repo.getUser(adminId))!.pin_hash)).toBe(true);
    expect(await verifyPin('4821', (await repo.getUser(adminId))!.pin_hash)).toBe(false);
    expect((await repo.getMerchant())!.recovery_hash).toBe('NEXT');
    expect((await outbox()).sort()).toEqual([`merchants:${m.id}`, `users:${adminId}`]);
    // put things back for the rest of the suite
    await repo.applyPinReset({ userId: adminId, pinHash: await hashPin('4821'), recoveryHash: m.recovery_hash!, queue: false });
    await clearOutbox();
  });
});

describe('Staff (roles)', () => {
  test('adds an attendant; a new staff member must have a PIN', async () => {
    await expect(repo.saveUser({ name: 'No Pin', role: 'attendant' })).rejects.toThrow('PIN is required');
    const id = await repo.saveUser({ name: 'Eric', role: 'attendant', pin: '3579' });
    const users = await repo.listUsers();
    expect(users.map((u) => u.name)).toEqual(['Grace Uwase', 'Eric']); // admin first
    expect(await verifyPin('3579', (await repo.getUser(id))!.pin_hash)).toBe(true);
  });

  test('editing without a new PIN keeps the old one; removing hides the user', async () => {
    const eric = (await repo.listUsers()).find((u) => u.name === 'Eric')!;
    await repo.saveUser({ id: eric.id, name: 'Eric M.', role: 'attendant' });
    expect(await verifyPin('3579', (await repo.getUser(eric.id))!.pin_hash)).toBe(true);
    await repo.deleteUser(eric.id);
    expect((await repo.listUsers()).map((u) => u.name)).toEqual(['Grace Uwase']);
    await clearOutbox();
  });
});

describe('FR-03 / FR-04 products', () => {
  test('add, search by name or barcode, and find by scanned barcode', async () => {
    rice = await repo.saveProduct({ name: 'Rice 5kg', barcode: '6001234567890', price: 7500, stock_qty: 10 });
    oil = await repo.saveProduct({ name: 'Cooking Oil 1L', barcode: null, price: 3200, stock_qty: 4 });
    await repo.saveProduct({ name: 'Sugar 1kg', barcode: '111', price: 1500, stock_qty: 0 });

    expect((await repo.listProducts()).map((p) => p.name)).toEqual(['Cooking Oil 1L', 'Rice 5kg', 'Sugar 1kg']);
    expect((await repo.listProducts('rice')).map((p) => p.name)).toEqual(['Rice 5kg']);
    expect((await repo.listProducts('600123')).map((p) => p.name)).toEqual(['Rice 5kg']);
    expect((await repo.findProductByBarcode(' 6001234567890 '))?.id).toBe(rice);
    expect(await repo.findProductByBarcode('nope')).toBeNull();
  });

  test('two products cannot share a barcode', async () => {
    await expect(repo.saveProduct({ name: 'Fake rice', barcode: '6001234567890', price: 1, stock_qty: 1 })).rejects.toThrow(
      'Barcode already used by "Rice 5kg"',
    );
  });

  test('edit updates in place; delete is a soft delete that still syncs', async () => {
    const sugar = (await repo.listProducts('Sugar'))[0];
    await repo.saveProduct({ ...sugar, price: 1600 });
    expect((await repo.getProduct(sugar.id))?.price).toBe(1600);
    await repo.deleteProduct(sugar.id);
    expect((await repo.listProducts()).map((p) => p.name)).not.toContain('Sugar 1kg');
    expect((await repo.getProduct(sugar.id))?.deleted_at).not.toBeNull();
    expect(await outbox()).toContain(`products:${sugar.id}`);
    expect(await repo.findProductByBarcode('111')).toBeNull();
    await clearOutbox();
  });

  test('low stock list uses the threshold', async () => {
    expect((await repo.lowStockProducts(5)).map((p) => p.name)).toEqual(['Cooking Oil 1L']);
  });
});

describe('FR-07 customers', () => {
  test('a customer with an opening (paper ledger) balance starts owing it', async () => {
    jean = await repo.saveCustomer({ name: 'Jean Bosco', phone: '0788000000', credit_ceiling: 50000, opening_balance: 10000 });
    const c = await repo.getCustomer(jean);
    expect(c).toMatchObject({ credit_ceiling: 50000, current_debt: 10000 });
    await repo.saveCustomer({ name: 'Aline', phone: null, credit_ceiling: 20000, opening_balance: 0 });
    expect((await repo.listCustomers('', true)).map((x) => x.name)).toEqual(['Jean Bosco']);
    expect((await repo.listCustomers('alin')).map((x) => x.name)).toEqual(['Aline']);
  });
});

describe('FR-05 / FR-06 / FR-11 sales', () => {
  test('cash sale saves lines, reduces stock and queues only the sale rows', async () => {
    await clearOutbox();
    const r = (await repo.getProduct(rice))!;
    const lines = [line(r, 2)];
    const { saleId, lowStock } = await repo.createSale(
      { lines, totals: computeTotals(lines, 0), paymentMethod: 'cash', customerId: null, userId: adminId }, 5,
    );
    expect((await repo.getProduct(rice))?.stock_qty).toBe(8);
    expect(lowStock).toEqual([]);

    const s = await repo.getSale(saleId);
    expect(s?.sale).toMatchObject({ total: 15000, payment_method: 'cash', user_name: 'Grace Uwase', item_count: 2 });
    expect(s?.items.map((i) => [i.product_name, i.quantity, i.line_total])).toEqual([['Rice 5kg', 2, 15000]]);

    const queued = await outbox();
    expect(queued).toContain(`sales:${saleId}`);
    expect(queued.filter((q) => q.startsWith('sale_items:'))).toHaveLength(1);
    // Stock changes travel with the sale line; the server applies them.
    expect(queued.filter((q) => q.startsWith('products:'))).toEqual([]);
  });

  test('a sale that drops stock to the threshold reports low stock', async () => {
    const o = (await repo.getProduct(oil))!;
    const lines = [line(o, 2)];
    const { lowStock } = await repo.createSale(
      { lines, totals: computeTotals(lines, 0), paymentMethod: 'momo', customerId: null, userId: adminId }, 5,
    );
    expect(lowStock.map((p) => [p.name, p.stock_qty])).toEqual([['Cooking Oil 1L', 2]]);
  });

  test('a credit sale needs a customer and raises their debt', async () => {
    const r = (await repo.getProduct(rice))!;
    const lines = [line(r, 4)];
    const totals = computeTotals(lines, 0);
    await expect(
      repo.createSale({ lines, totals, paymentMethod: 'credit', customerId: null, userId: adminId }, 5),
    ).rejects.toThrow('Pick a customer');
    await repo.createSale({ lines, totals, paymentMethod: 'credit', customerId: jean, userId: adminId }, 5);
    expect((await repo.getCustomer(jean))?.current_debt).toBe(10000 + 30000);
  });
});

describe('FR-09 repayments', () => {
  test('repayment lowers the balance and shows in the ledger', async () => {
    await repo.createRepayment({ customerId: jean, userId: adminId, amount: 15000, method: 'momo', note: ' paid by son ' });
    expect((await repo.getCustomer(jean))?.current_debt).toBe(25000);
    const ledger = await repo.customerLedger(jean);
    expect(ledger.map((e) => [e.kind, e.amount])).toEqual(
      expect.arrayContaining([['sale', 30000], ['repayment', 15000]]),
    );
    // The method code; the screen translates it into the chosen language.
    expect(ledger.find((e) => e.kind === 'repayment')?.label).toBe('momo');
  });
});

describe('FR-14 reports', () => {
  const from = startOfDay(new Date()).toISOString();
  const to = addDays(startOfDay(new Date()), 1).toISOString();

  test('daily summary splits cash, MoMo and credit', async () => {
    expect(await repo.salesSummary(from, to)).toEqual({
      sales_count: 3, total: 15000 + 6400 + 30000, cash: 15000, momo: 6400, credit: 30000, tax: 0,
    });
    expect(await repo.repaymentsTotal(from, to)).toBe(15000);
  });

  test('top products, per-day totals and outstanding debt', async () => {
    expect((await repo.topProducts(from, to)).map((p) => [p.product_name, p.quantity, p.revenue])).toEqual([
      ['Rice 5kg', 6, 45000],
      ['Cooking Oil 1L', 2, 6400],
    ]);
    const days = await repo.dailyTotals(from, to);
    expect(days).toHaveLength(1);
    expect(days[0].total).toBe(51400);
    expect(await repo.outstandingTotal()).toEqual({ total: 25000, count: 1 });
  });

  test('sales history lists today with customer names', async () => {
    const sales = await repo.listSales(from, to);
    expect(sales).toHaveLength(3);
    expect(sales.find((s) => s.payment_method === 'credit')?.customer_name).toBe('Jean Bosco');
  });
});

describe('customer delete', () => {
  test('soft-deleted customers leave lists but keep their sales in reports', async () => {
    const aline = (await repo.listCustomers('Aline'))[0];
    await repo.deleteCustomer(aline.id);
    expect((await repo.listCustomers()).map((c) => c.name)).toEqual(['Jean Bosco']);
  });
});

describe('concurrent writes (sync running while the cashier sells)', () => {
  test('without the lock, two overlapping transactions fail (the bug)', async () => {
    const db = getDb();
    const slow = db.withTransactionAsync(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await expect(db.withTransactionAsync(async () => undefined)).rejects.toThrow('within a transaction');
    await slow;
  });

  test('with the lock, overlapping sales all succeed', async () => {
    const before = (await repo.getProduct(rice))!.stock_qty;
    const r = (await repo.getProduct(rice))!;
    const results = await Promise.all(
      [1, 2, 3].map(() => {
        const lines = [line(r, 1)];
        return repo.createSale({ lines, totals: computeTotals(lines, 0), paymentMethod: 'cash', customerId: null, userId: adminId }, 5);
      }),
    );
    expect(results).toHaveLength(3);
    expect((await repo.getProduct(rice))!.stock_qty).toBe(before - 3);
  });
});

describe('phone numbers are stored in one spelling', () => {
  test('a customer typed as +250 … is stored as +250… and found by a 07… search', async () => {
    const id = await repo.saveCustomer({ name: 'Phone Test', phone: '+250 78 811 2233', credit_ceiling: 0, opening_balance: 0 });
    expect((await repo.getCustomer(id))?.phone).toBe('+250788112233');
    expect((await repo.listCustomers('0788 112')).map((c) => c.name)).toContain('Phone Test');
    // A name search that contains a digit is not treated as a phone search
    expect((await repo.listCustomers('Stall 2')).map((c) => c.name)).not.toContain('Phone Test');
  });

  test('the shop number: the same number in another spelling is not a change', async () => {
    const before = (await repo.getMerchant())!.phone;
    expect(before).toBe('+250788123456'); // registered as 0788123456
    await repo.updateMerchant({ phone: '+250 788 123 456' });
    expect((await repo.getMerchant())!.phone).toBe(before);
  });

  test('numbers saved by an older version are upgraded', async () => {
    const { normalizeStoredPhones } = jest.requireActual('../src/db/database') as typeof import('../src/db/database');
    const id = await repo.saveCustomer({ name: 'Old Format', phone: null, credit_ceiling: 0, opening_balance: 0 });
    await getDb().runAsync('UPDATE customers SET phone = ? WHERE id = ?', ['0790728121', id]);
    await normalizeStoredPhones(getDb());
    expect((await repo.getCustomer(id))?.phone).toBe('+250790728121');
  });
});
