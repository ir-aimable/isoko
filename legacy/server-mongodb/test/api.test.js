// Integration tests.
//  Default: a throwaway in-memory MongoDB replica set (downloads mongod once).
//  TEST_DATABASE_URL=<uri of an EMPTY database>: use that instead. The tests
//  refuse to run if it has data, and drop it when finished.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'test-secret';
process.env.AUTH_RATE_LIMIT = '100'; // production keeps 10 per 15 min
const { createApp } = require('../src/app');
const { migrate } = require('../src/migrate');
const { connect, close, col, getDb } = require('../src/db');

let mongo;
let server;
let base;
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

async function call(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

const merchantId = uuid();
const adminId = uuid();
const attendantId = uuid();
const phone = '0788123456';
const RECOVERY_CODE = 'K7QH9MXP2WRD';
let adminToken;
let attendantToken;

let ownsTestDb = false;

before(async () => {
  if (process.env.TEST_DATABASE_URL) {
    await connect(process.env.TEST_DATABASE_URL);
    const existing = await getDb().listCollections({}, { nameOnly: true }).toArray();
    if (existing.length) {
      throw new Error(`Test database "${getDb().databaseName}" is not empty. Point TEST_DATABASE_URL at an empty database.`);
    }
    ownsTestDb = true;
  } else {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connect(mongo.getUri('mpos_test'));
  }
  await migrate();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  if (ownsTestDb) await getDb().dropDatabase();
  await close();
  await mongo?.stop();
});

test('FR-01 register a shop with a 4-digit PIN', async () => {
  const bad = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: merchantId, shop_name: 'Test', owner_name: 'Owner', phone }, user: { id: adminId, name: 'Owner' }, pin: '12' },
  });
  assert.equal(bad.status, 400);

  const res = await call('/api/auth/register', {
    method: 'POST',
    body: {
      merchant: {
        id: merchantId, shop_name: 'Mama Grace Shop', owner_name: 'Grace', phone, tax_rate: 0,
        recovery_hash: bcrypt.hashSync(RECOVERY_CODE, 8),
      },
      user: { id: adminId, name: 'Grace' },
      pin: '4821',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.role, 'admin');
  adminToken = res.body.token;

  const dup = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: uuid(), shop_name: 'Other shop', owner_name: 'Someone', phone }, user: { id: uuid(), name: 'Someone' }, pin: '4821' },
  });
  assert.equal(dup.status, 409);
});

test('FR-02 login requires the right PIN', async () => {
  const wrong = await call('/api/auth/login', { method: 'POST', body: { phone, pin: '0000' } });
  assert.equal(wrong.status, 401);
  const ok = await call('/api/auth/login', { method: 'POST', body: { phone, pin: '4821' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.userId, adminId);
  assert.equal(ok.body.merchant.id, merchantId);
});

const productId = uuid();
const customerId = uuid();

test('admin pushes products, customers and an attendant', async () => {
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    body: {
      changes: [
        { table: 'products', row: { id: productId, name: 'Rice 5kg', price: 7500, stock_qty: 10, barcode: '123', updated_at: now(), deleted_at: null } },
        { table: 'customers', row: { id: customerId, name: 'Jean', phone: '0788000000', credit_ceiling: 20000, opening_balance: 0, updated_at: now(), deleted_at: null } },
        { table: 'users', row: { id: attendantId, name: 'Eric', role: 'attendant', pin_hash: await bcrypt.hash('3579', 8), updated_at: now(), deleted_at: null } },
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rejected, []);

  const login = await call('/api/auth/login', { method: 'POST', body: { phone, pin: '3579', userId: attendantId } });
  assert.equal(login.status, 200);
  assert.equal(login.body.role, 'attendant');
  attendantToken = login.body.token;
});

test('attendant can record a sale but cannot change credit limits or delete', async () => {
  const saleId = uuid();
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: attendantToken,
    body: {
      changes: [
        { table: 'customers', row: { id: customerId, name: 'Jean', credit_ceiling: 999999, opening_balance: 0, updated_at: now() } },
        { table: 'sales', row: { id: saleId, user_id: attendantId, customer_id: customerId, receipt_no: 'R1', subtotal: 15000, tax: 0, total: 15000, payment_method: 'credit', created_at: now(), updated_at: now(), deleted_at: null } },
        { table: 'sale_items', row: { id: uuid(), sale_id: saleId, product_id: productId, product_name: 'Rice 5kg', unit_price: 7500, quantity: 2, line_total: 15000, updated_at: now(), deleted_at: null } },
        { table: 'repayments', row: { id: uuid(), customer_id: customerId, user_id: attendantId, amount: 5000, method: 'cash', created_at: now(), updated_at: now(), deleted_at: now() } },
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.rejected.map((r) => r.table).sort(), ['customers', 'repayments']);

  const customer = await col('customers').findOne({ _id: customerId });
  assert.equal(customer.credit_ceiling, 20000);
});

test('rows with bad data are rejected one by one', async () => {
  const goodId = uuid();
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    body: {
      changes: [
        { table: 'sales', row: { id: uuid(), receipt_no: 'R2', subtotal: 1, tax: 0, total: 1, payment_method: 'bitcoin', created_at: now(), updated_at: now() } },
        { table: 'products', row: { id: uuid(), name: { $gt: '' }, price: 1, stock_qty: 1, updated_at: now() } },
        { table: 'products', row: { id: goodId, name: 'Beans 1kg', price: 1200, stock_qty: 5, updated_at: now(), deleted_at: null } },
      ],
    },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.rejected.length, 2);
  assert.ok(await col('products').findOne({ _id: goodId }));
});

test('FR-11 a synced sale line reduces cloud stock exactly once', async () => {
  const product = await col('products').findOne({ _id: productId });
  assert.equal(product.stock_qty, 8);
});

test('FR-13 pull returns changes after the cursor and paginates', async () => {
  const first = await call('/api/sync/pull?since=0&limit=2', { token: adminToken });
  assert.equal(first.status, 200);
  assert.equal(first.body.hasMore, true);
  const anyRow = Object.values(first.body.changes)[0][0];
  assert.ok(anyRow.id && !anyRow._id, 'rows use id, not _id');

  let cursor = first.body.cursor;
  for (;;) {
    const page = await call(`/api/sync/pull?since=${cursor}&limit=2`, { token: adminToken });
    assert.ok(page.body.cursor >= cursor);
    cursor = page.body.cursor;
    if (!page.body.hasMore) break;
  }
  const empty = await call(`/api/sync/pull?since=${cursor}`, { token: adminToken });
  assert.deepEqual(empty.body.changes, {});
});

test('last-write-wins keeps the newer edit', async () => {
  const older = new Date(Date.now() - 60_000).toISOString();
  await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    body: { changes: [{ table: 'products', row: { id: productId, name: 'Old name', price: 1, stock_qty: 0, updated_at: older, deleted_at: null } }] },
  });
  const product = await col('products').findOne({ _id: productId });
  assert.equal(product.name, 'Rice 5kg');
});

test('another shop cannot overwrite this shop\'s records', async () => {
  const other = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: uuid(), shop_name: 'Other shop', owner_name: 'Other', phone: '0722000111' }, user: { id: uuid(), name: 'Other' }, pin: '2580' },
  });
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: other.body.token,
    body: { changes: [{ table: 'products', row: { id: productId, name: 'Hijacked', price: 1, stock_qty: 0, updated_at: now(), deleted_at: null } }] },
  });
  assert.equal(res.body.rejected.length, 1);
  assert.equal((await col('products').findOne({ _id: productId })).name, 'Rice 5kg');
});

test('FR-14 reports: debtors and sales totals', async () => {
  await call('/api/sync/push', {
    method: 'POST',
    token: attendantToken,
    body: { changes: [{ table: 'repayments', row: { id: uuid(), customer_id: customerId, user_id: attendantId, amount: 5000, method: 'momo', created_at: now(), updated_at: now(), deleted_at: null } }] },
  });
  const debtors = await call('/api/reports/debtors', { token: adminToken });
  assert.equal(debtors.status, 200);
  assert.equal(debtors.body.customers[0].current_debt, 10000);
  assert.equal(debtors.body.totalOutstanding, 10000);

  const sales = await call('/api/reports/sales?period=daily', { token: adminToken });
  assert.equal(sales.status, 200);
  assert.equal(sales.body.rows[0].credit, 15000);

  const forbidden = await call('/api/reports/debtors', { token: attendantToken });
  assert.equal(forbidden.status, 403);
});

test('FR-15 forgot PIN: the recovery code resets the owner PIN once, and old logins stop working', async () => {
  const oldAdminToken = adminToken;
  const nextHash = bcrypt.hashSync('M2NP3QR4ST5U', 8);
  // Tokens carry whole seconds; make sure the reset happens in a later second.
  await new Promise((r) => setTimeout(r, 1100));

  const wrong = await call('/api/auth/recover', {
    method: 'POST',
    body: { phone, recoveryCode: 'AAAAAAAAAAAA', newPin: '6402', newRecoveryHash: nextHash },
  });
  assert.equal(wrong.status, 401);
  const unknownPhone = await call('/api/auth/recover', {
    method: 'POST',
    body: { phone: '0700000001', recoveryCode: RECOVERY_CODE, newPin: '6402', newRecoveryHash: nextHash },
  });
  assert.equal(unknownPhone.status, 401);
  assert.equal(unknownPhone.body.error, wrong.body.error, 'same message: no hint which part was wrong');

  const ok = await call('/api/auth/recover', {
    method: 'POST',
    body: { phone, recoveryCode: RECOVERY_CODE, newPin: '6402', newRecoveryHash: nextHash },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.userId, adminId);
  assert.equal(ok.body.merchant.recovery_hash, nextHash);

  // Old PIN no longer works, new one does
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { phone, pin: '4821' } })).status, 401);
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { phone, pin: '6402' } })).status, 200);

  // Logins issued before the reset are cancelled; the new one works
  assert.equal((await call('/api/sync/pull?since=0', { token: oldAdminToken })).status, 401);
  assert.equal((await call('/api/sync/pull?since=0', { token: ok.body.token })).status, 200);

  // The code works only once
  const reuse = await call('/api/auth/recover', {
    method: 'POST',
    body: { phone, recoveryCode: RECOVERY_CODE, newPin: '1357', newRecoveryHash: nextHash },
  });
  assert.equal(reuse.status, 401);
  adminToken = ok.body.token;
});

test('a removed staff member is signed out of the cloud immediately', async () => {
  assert.equal((await call('/api/sync/pull?since=0', { token: attendantToken })).status, 200);
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    body: {
      changes: [{
        table: 'users',
        row: { id: attendantId, name: 'Eric', role: 'attendant', pin_hash: (await col('users').findOne({ _id: attendantId })).pin_hash, updated_at: now(), deleted_at: now() },
      }],
    },
  });
  assert.deepEqual(res.body.rejected, []);
  assert.equal((await call('/api/sync/pull?since=0', { token: attendantToken })).status, 401);
});

test('one phone number = one shop', async () => {
  // Another shop trying to register with this shop's number is told it is taken
  const other = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: uuid(), shop_name: 'Copy Shop', owner_name: 'Someone', phone }, user: { id: uuid(), name: 'Someone' }, pin: '4821' },
  });
  assert.equal(other.status, 409);
  assert.equal(other.body.code, 'PHONE_TAKEN');

  // This shop retrying its own registration is told to log in instead
  const again = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: merchantId, shop_name: 'Mama Grace Shop', owner_name: 'Grace', phone }, user: { id: adminId, name: 'Grace' }, pin: '4821' },
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'ALREADY_REGISTERED');

  // The number check used while registering
  assert.deepEqual((await call('/api/auth/phone-check', { method: 'POST', body: { phone } })).body, { available: false });
  assert.deepEqual((await call('/api/auth/phone-check', { method: 'POST', body: { phone: '0733999888' } })).body, { available: true });

  // A shop cannot change its number to one another shop uses
  const shop = await col('merchants').findOne({ _id: merchantId });
  const res = await call('/api/sync/push', {
    method: 'POST',
    token: adminToken,
    body: {
      changes: [{
        table: 'merchants',
        row: { id: merchantId, shop_name: shop.shop_name, owner_name: shop.owner_name, phone: '0722000111', location: null, tax_rate: 0, low_stock_threshold: 5, currency: 'RWF', updated_at: now() },
      }],
    },
  });
  assert.equal(res.status, 200);
  assert.match(res.body.rejected[0].reason, /already used by another shop/);
  assert.equal((await col('merchants').findOne({ _id: merchantId })).phone, '+250788123456');
});

test('any spelling of a number is the same shop', async () => {
  // Registered above as 0788123456; it is stored as +250788123456
  assert.equal((await col('merchants').findOne({ _id: merchantId })).phone, '+250788123456');

  // Log in with other spellings
  for (const spelling of ['+250 78 812 3456', '250788123456', '788123456', '00250788123456', '078-812-3456']) {
    const res = await call('/api/auth/login', { method: 'POST', body: { phone: spelling, pin: '6402' } });
    assert.equal(res.status, 200, spelling);
  }

  // The number check and registration see it as taken in any spelling
  assert.deepEqual((await call('/api/auth/phone-check', { method: 'POST', body: { phone: '+250788123456' } })).body, { available: false });
  const copy = await call('/api/auth/register', {
    method: 'POST',
    body: { merchant: { id: uuid(), shop_name: 'Copy Shop', owner_name: 'Someone', phone: '+250 788 123 456' }, user: { id: uuid(), name: 'Someone' }, pin: '2580' },
  });
  assert.equal(copy.status, 409);
  assert.equal(copy.body.code, 'PHONE_TAKEN');

  // Not a phone number at all
  assert.equal((await call('/api/auth/phone-check', { method: 'POST', body: { phone: '12345' } })).status, 400);
});

test('a shop saved before numbers were normalised is still found', async () => {
  const legacyId = uuid();
  const legacyAdmin = uuid();
  await col('merchants').insertOne({
    _id: legacyId, shop_name: 'Old Shop', owner_name: 'Old', phone: '0723456789', location: null,
    tax_rate: 0, low_stock_threshold: 5, currency: 'RWF', recovery_hash: null,
    created_at: new Date(), updated_at: new Date(), rev: 1,
  });
  await col('users').insertOne({
    _id: legacyAdmin, merchant_id: legacyId, name: 'Old', role: 'admin',
    pin_hash: bcrypt.hashSync('1357', 8), updated_at: new Date(), deleted_at: null, rev: 1,
  });
  const res = await call('/api/auth/login', { method: 'POST', body: { phone: '+250 72 345 6789', pin: '1357' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.merchantId, legacyId);
  assert.deepEqual((await call('/api/auth/phone-check', { method: 'POST', body: { phone: '+250723456789' } })).body, { available: false });
});
