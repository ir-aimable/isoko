// End-to-end sync between two simulated phones and a real API server.
// Runs only when E2E_API_URL points at a server backed by a throwaway database:
//   E2E_API_URL=http://localhost:4100 npx jest test/sync.e2e.test.ts
/* eslint-disable @typescript-eslint/no-require-imports */
import type * as RepoT from '../src/db/repo';
import type * as SyncT from '../src/sync/syncEngine';
import type * as DbT from '../src/db/database';
import type * as ApiT from '../src/sync/api';
import { computeTotals, CartLine } from '../src/logic/cart';

const API = process.env.E2E_API_URL;
const maybe = API ? describe : describe.skip;

// jest-expo replaces fetch with an empty stub. Give the app a real HTTP client.
function nodeFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal } = {}) {
  const { request } = require(url.startsWith('https') ? 'node:https' : 'node:http');
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method ?? 'GET', headers: init.headers }, (res: NodeJS.ReadableStream & { statusCode: number }) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () =>
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => body }),
      );
    });
    req.on('error', reject);
    init.signal?.addEventListener('abort', () => req.destroy(new Error('aborted')));
    if (init.body) req.write(init.body);
    req.end();
  });
}
beforeAll(() => {
  Object.defineProperty(globalThis, 'fetch', { value: nodeFetch, writable: true, configurable: true });
});

interface Phone {
  db: typeof DbT;
  repo: typeof RepoT;
  sync: typeof SyncT;
  api: typeof ApiT;
}

/** A fresh app instance: its own SQLite database, secure store and sync engine. */
async function newPhone(): Promise<Phone> {
  let phone!: Phone;
  jest.isolateModules(() => {
    phone = {
      db: require('../src/db/database'),
      repo: require('../src/db/repo'),
      sync: require('../src/sync/syncEngine'),
      api: require('../src/sync/api'),
    };
  });
  await phone.db.initDatabase();
  await phone.api.setApiUrl(API!);
  return phone;
}

const setOnline = (on: boolean) => {
  (globalThis as { __ONLINE__?: boolean }).__ONLINE__ = on;
};

const line = (p: { id: string; name: string; price: number; stock_qty: number }, qty: number): CartLine => ({
  productId: p.id, name: p.name, unitPrice: p.price, quantity: qty, stockQty: p.stock_qty,
});

maybe('FR-12 / FR-13 offline-first sync between two phones', () => {
  const phoneNo = `078${Math.floor(1000000 + Math.random() * 8999999)}`;
  let A: Phone;
  let B: Phone;
  let adminId: string;
  let attendantId: string;
  let riceId: string;
  let jeanId: string;
  let recoveryCode: string;

  beforeAll(async () => {
    A = await newPhone();
  });

  afterAll(() => setOnline(true));

  test('phone A works fully offline: register, stock up, sell on credit', async () => {
    setOnline(false);
    const { admin, recoveryCode: code } = await A.repo.createShop({ shopName: 'E2E Shop', ownerName: 'Grace', phone: phoneNo, location: 'Stall 1', pin: '4821' });
    recoveryCode = code;
    adminId = admin.id;
    A.sync.setSessionCredentials(admin.id, '4821');

    riceId = await A.repo.saveProduct({ name: 'Rice 5kg', barcode: '600100', price: 7500, stock_qty: 10 });
    jeanId = await A.repo.saveCustomer({ name: 'Jean', phone: '0788000000', credit_ceiling: 50000, opening_balance: 5000 });
    attendantId = await A.repo.saveUser({ name: 'Eric', role: 'attendant', pin: '3579' });

    const rice = (await A.repo.getProduct(riceId))!;
    const lines = [line(rice, 2)];
    await A.repo.createSale({ lines, totals: computeTotals(lines, 0), paymentMethod: 'credit', customerId: jeanId, userId: adminId }, 5);

    await A.sync.syncNow();
    expect(A.sync.getSyncState().status).toBe('offline');
    expect(A.sync.getSyncState().pending).toBeGreaterThanOrEqual(5);
  });

  test('back online, phone A registers the shop in the cloud and uploads everything', async () => {
    setOnline(true);
    await A.sync.syncNow();
    expect(A.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0, message: null });
    expect(await A.db.getMeta('cloud_registered')).toBe('1');
    // Server applied the sale line to stock; the pull brought it back unchanged.
    expect((await A.repo.getProduct(riceId))?.stock_qty).toBe(8);
  });

  test('phone B: attendant restores the shop with the shop phone + own PIN', async () => {
    B = await newPhone();
    const { merchant, user } = await B.sync.restoreFromCloud(phoneNo, '3579');
    expect(merchant.shop_name).toBe('E2E Shop');
    expect(user).toMatchObject({ id: attendantId, role: 'attendant' });
    expect((await B.repo.listProducts()).map((p) => [p.name, p.stock_qty])).toEqual([['Rice 5kg', 8]]);
    expect((await B.repo.getCustomer(jeanId))?.current_debt).toBe(5000 + 15000);
    expect((await B.repo.listUsers()).map((u) => u.name)).toEqual(['Grace', 'Eric']);
  });

  test('phone B sells and takes a repayment; the server refuses its credit-limit change', async () => {
    const rice = (await B.repo.getProduct(riceId))!;
    const lines = [line(rice, 1)];
    await B.repo.createSale({ lines, totals: computeTotals(lines, 0), paymentMethod: 'credit', customerId: jeanId, userId: attendantId }, 5);
    await B.repo.createRepayment({ customerId: jeanId, userId: attendantId, amount: 10000, method: 'cash', note: null });

    // The app hides this screen from attendants; simulate a tampered client anyway.
    const jean = (await B.repo.getCustomer(jeanId))!;
    await B.repo.saveCustomer({ ...jean, credit_ceiling: 999999 });

    await B.sync.syncNow();
    expect(B.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0 });
  });

  test('phone A receives phone B\'s sale and repayment; the credit limit stays 50,000', async () => {
    await A.sync.syncNow();
    const jean = (await A.repo.getCustomer(jeanId))!;
    expect(jean.credit_ceiling).toBe(50000);
    expect(jean.current_debt).toBe(5000 + 15000 + 7500 - 10000);
    expect((await A.repo.getProduct(riceId))?.stock_qty).toBe(7);
    expect((await A.repo.customerLedger(jeanId)).map((e) => e.kind).sort()).toEqual(['repayment', 'sale', 'sale']);
  });

  test('admin edits and deletes on phone A reach phone B', async () => {
    const rice = (await A.repo.getProduct(riceId))!;
    await A.repo.saveProduct({ ...rice, price: 8000, stock_qty: 20 });
    const beans = await A.repo.saveProduct({ name: 'Beans 1kg', barcode: null, price: 1200, stock_qty: 3 });
    await A.repo.deleteProduct(beans);
    await A.sync.syncNow();

    await B.sync.syncNow();
    const onB = await B.repo.listProducts();
    expect(onB.map((p) => [p.name, p.price, p.stock_qty])).toEqual([['Rice 5kg', 8000, 20]]);
  });

  test('an expired login token is renewed automatically with the session PIN', async () => {
    await A.api.setToken('expired.or.invalid');
    const lines = [line((await A.repo.getProduct(riceId))!, 1)];
    await A.repo.createSale({ lines, totals: computeTotals(lines, 0), paymentMethod: 'cash', customerId: null, userId: adminId }, 5);

    await A.sync.syncNow(); // 401 -> token cleared
    await A.sync.syncNow(); // logs in again with the PIN from the unlocked session
    expect(A.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0 });
  });

  test('the shop registered as 07… is restored when the number is typed as +250 …', async () => {
    const international = `+250 ${phoneNo.slice(1, 3)} ${phoneNo.slice(3, 6)} ${phoneNo.slice(6)}`; // +250 78 x…
    const P = await newPhone();
    const { merchant } = await P.sync.restoreFromCloud(international, '3579'); // attendant PIN
    expect(merchant.shop_name).toBe('E2E Shop');
    expect(merchant.phone).toBe(`+250${phoneNo.slice(1)}`);
  });

  test('logout clears the phone, and "Restore shop" brings everything back from the cloud', async () => {
    await A.sync.syncNow();
    expect(await A.sync.backupStatus()).toMatchObject({ pending: 0, everBackedUp: true });
    const productsBefore = (await A.repo.listProducts()).map((p) => [p.name, p.price, p.stock_qty]);
    const debtBefore = (await A.repo.getCustomer(jeanId))!.current_debt;

    // What the Logout button does after the owner PIN is checked
    await A.sync.endSyncForLogout();
    await A.db.resetDatabase();
    expect(await A.repo.getMerchant()).toBeNull();
    expect(await A.api.getToken()).toBeNull();

    // Same phone, "I already have an account"
    await A.api.setApiUrl(API!);
    const { merchant } = await A.sync.restoreFromCloud(phoneNo, '4821');
    expect(merchant.shop_name).toBe('E2E Shop');
    expect((await A.repo.listProducts()).map((p) => [p.name, p.price, p.stock_qty])).toEqual(productsBefore);
    expect((await A.repo.getCustomer(jeanId))!.current_debt).toBe(debtBefore);
  });

  test('FR-15 online: the cloud checks the recovery code and the new PIN works on any phone', async () => {
    // Phone A was restored above with the owner PIN 4821.
    const res = await A.sync.resetOwnerPin({ userId: adminId, code: recoveryCode.toLowerCase(), newPin: '6402' });
    expect(res.via).toBe('cloud');
    expect(res.newCode).not.toBe(recoveryCode);
    recoveryCode = res.newCode;
    await A.sync.syncNow();
    expect(A.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0 });

    const C = await newPhone();
    const { user } = await C.sync.restoreFromCloud(phoneNo, '6402');
    expect(user.id).toBe(adminId);
  });

  test('FR-15 offline: reset on the phone, then the cloud catches up when back online', async () => {
    setOnline(false);
    const res = await A.sync.resetOwnerPin({ userId: adminId, code: recoveryCode, newPin: '1593' });
    expect(res.via).toBe('phone');
    recoveryCode = res.newCode;
    // A sale made after the reset, while still offline
    const lines = [line((await A.repo.getProduct(riceId))!, 1)];
    await A.repo.createSale({ lines, totals: computeTotals(lines, 0), paymentMethod: 'cash', customerId: null, userId: adminId }, 5);

    setOnline(true);
    A.sync.setSessionCredentials(adminId, '1593'); // the owner unlocks with the new PIN
    await A.sync.syncNow(); // cloud still had 6402: proves the reset with the used code
    expect(A.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0 });

    const D = await newPhone();
    await D.sync.restoreFromCloud(phoneNo, '1593');
    expect(await D.sync.backupStatus()).toMatchObject({ everBackedUp: true });
  });

  test('FR-15 new phone: forgot the PIN, restore with the recovery code', async () => {
    const E = await newPhone();
    await expect(E.sync.recoverFromCloud(phoneNo, 'AAAA-AAAA-AAAA', '2468')).rejects.toThrow("recovery code isn't right");
    const { merchant, user, newCode } = await E.sync.recoverFromCloud(phoneNo, recoveryCode, '2468');
    expect(merchant.shop_name).toBe('E2E Shop');
    expect(user.id).toBe(adminId);
    expect(newCode).not.toBe(recoveryCode);
    expect((await E.repo.listProducts()).map((p) => p.name)).toContain('Rice 5kg');
    // The used code is gone everywhere
    const F = await newPhone();
    await expect(F.sync.recoverFromCloud(phoneNo, recoveryCode, '1357')).rejects.toThrow("recovery code isn't right");
  });

  test('one number = one shop: an offline shop reusing a number never gets into the other shop', async () => {
    // A different trader registers offline with E2E Shop's number AND the same owner PIN.
    setOnline(false);
    const G = await newPhone();
    const { admin } = await G.repo.createShop({ shopName: 'Copycat', ownerName: 'Other', phone: phoneNo, location: '', pin: '2468' });
    G.sync.setSessionCredentials(admin.id, '2468');
    await G.repo.saveProduct({ name: 'Copycat Secret Item', barcode: null, price: 1, stock_qty: 1 });

    setOnline(true);
    await G.sync.syncNow();
    expect(G.sync.getSyncState()).toMatchObject({ status: 'error', phoneConflict: true });
    expect(await G.api.getToken()).toBeNull();

    // E2E Shop is untouched
    const H = await newPhone();
    await H.sync.restoreFromCloud(phoneNo, '2468');
    expect((await H.repo.getMerchant())!.shop_name).toBe('E2E Shop');
    expect((await H.repo.listProducts()).map((p) => p.name)).not.toContain('Copycat Secret Item');

    // The other trader picks their own number and is backed up as a separate shop
    const ownNumber = `072${Math.floor(1000000 + Math.random() * 8999999)}`;
    await G.repo.updateMerchant({ phone: ownNumber });
    await G.sync.syncNow();
    expect(G.sync.getSyncState()).toMatchObject({ status: 'idle', pending: 0, phoneConflict: false });
    // ...and after that first backup the number is locked
    await expect(G.repo.updateMerchant({ phone: '0788000001' })).rejects.toThrow('cannot be changed');
  });

  test('a wrong PIN cannot restore the shop', async () => {
    const C = await newPhone();
    await expect(C.sync.restoreFromCloud(phoneNo, '0000')).rejects.toThrow('Wrong phone number or PIN');
  });
});
