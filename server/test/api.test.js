const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

let api;
let db;

before(async () => {
  const stack = await h.startStack();
  api = h.client(stack.baseUrl);
  db = stack.db;
});
after(h.stopStack);

const push = (token, changes) => api.post('/api/sync/push', { changes }, token);
const pullAll = async (token, since = 0) => (await api.get(`/api/sync/pull?since=${since}`, token)).body;

/** Shop with one product (stock 50) and one customer (limit 20,000). */
async function shopWithStock(opts) {
  const shop = await h.registerShop(api, opts);
  const rice = h.product();
  const bosco = h.customer();
  const res = await push(shop.token, [
    { table: 'products', row: rice },
    { table: 'customers', row: bosco },
    { table: 'stock_adjustments', row: { id: h.uuid(), product_id: rice.id, user_id: shop.ownerId, quantity: 50, reason: 'opening', created_at: h.now() } },
  ]);
  assert.equal(res.body.rejected.length, 0, JSON.stringify(res.body.rejected));
  return { ...shop, rice, bosco };
}

async function addAttendant(shop, pin = '1357') {
  const id = h.uuid();
  const res = await push(shop.token, [{ table: 'users', row: { id, full_name: 'Eric Mugisha', role: 'attendant', pin_hash: h.hash(pin), created_at: h.now(), updated_at: h.now(), deleted_at: null } }]);
  assert.equal(res.body.rejected.length, 0);
  const login = await api.post('/api/auth/login', { phone: shop.phone, pin, userId: id });
  assert.equal(login.status, 200);
  return { id, token: login.body.token };
}

const balanceOf = async (customerId) => (await db.query('SELECT balance FROM customer_balances WHERE customer_id = $1', [customerId])).rows[0].balance;
const stockOf = async (productId) => (await db.query('SELECT stock_qty FROM product_stock WHERE product_id = $1', [productId])).rows[0].stock_qty;

describe('schema', () => {
  test('migrations are recorded and re-running them changes nothing', async () => {
    const applied = await require('../src/migrate').migrate({ quiet: true });
    assert.deepEqual(applied, []);
    const { rows } = await db.query('SELECT version FROM schema_migrations');
    assert.ok(rows.some((r) => r.version === '001_schema.sql'));
  });

  test('balances, stock and totals are views, not stored columns (3NF)', async () => {
    const { rows } = await db.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name IN ('balance', 'current_debt', 'stock_qty', 'total', 'subtotal')
         AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE')`,
    );
    assert.deepEqual(rows, []);
  });
});

describe('auth', () => {
  test('register, then log in with any spelling of the phone number', async () => {
    const shop = await h.registerShop(api);
    const intl = `+250 ${shop.phone.slice(1, 3)} ${shop.phone.slice(3)}`;
    const res = await api.post('/api/auth/login', { phone: intl, pin: shop.pin });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, shop.ownerId);
    assert.equal(res.body.user.is_owner, true);
    assert.equal(res.body.shop.phone, `+250${shop.phone.slice(1)}`);
  });

  test('wrong PIN and unknown phone get the same answer', async () => {
    const shop = await h.registerShop(api);
    const a = await api.post('/api/auth/login', { phone: shop.phone, pin: '0000' });
    const b = await api.post('/api/auth/login', { phone: h.nextPhone(), pin: shop.pin });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.deepEqual(a.body, b.body);
  });

  test('a phone number can only belong to one shop', async () => {
    const shop = await h.registerShop(api);
    const again = await api.post('/api/auth/register', {
      shop: { id: h.uuid(), shop_name: 'Other', phone: shop.phone },
      owner: { id: h.uuid(), full_name: 'Other Owner' },
      pin: '1234',
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'PHONE_TAKEN');
    const check = await api.post('/api/auth/phone-check', { phone: shop.phone });
    assert.equal(check.body.available, false);
  });

  test('re-registering the same shop id says ALREADY_REGISTERED', async () => {
    const shop = await h.registerShop(api);
    const again = await api.post('/api/auth/register', {
      shop: { id: shop.shopId, shop_name: 'Mama Grace', phone: shop.phone },
      owner: { id: shop.ownerId, full_name: 'Grace Uwase' },
      pin: '2580',
    });
    assert.equal(again.body.code, 'ALREADY_REGISTERED');
  });

  test('protected routes need a valid token', async () => {
    assert.equal((await api.get('/api/sync/pull')).status, 401);
    assert.equal((await api.get('/api/sync/pull', 'garbage')).status, 401);
  });

  test('recovery code resets the owner PIN once and cancels older logins', async () => {
    const shop = await h.registerShop(api);
    const body = { phone: shop.phone, recoveryCode: 'ABCDEFGH2345', newPin: '9753', newRecoveryHash: h.hash('ZZZZYYYYXXXX') };
    const ok = await api.post('/api/auth/recover', body);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.id, shop.ownerId);
    // Same code again: refused (one-time use).
    assert.equal((await api.post('/api/auth/recover', { ...body, newPin: '1111' })).status, 401);
    // The new PIN works, the old one and the old token don't.
    assert.equal((await api.post('/api/auth/login', { phone: shop.phone, pin: '9753' })).status, 200);
    assert.equal((await api.post('/api/auth/login', { phone: shop.phone, pin: shop.pin })).status, 401);
    const stale = await api.get('/api/sync/pull', shop.token);
    assert.equal(stale.status, 401);
    assert.equal(stale.body.code, 'PIN_CHANGED');
    assert.equal((await api.get('/api/sync/pull', ok.body.token)).status, 200);
  });
});

describe('sync', () => {
  test('pushed rows come back in revision order, and stock is derived', async () => {
    const shop = await shopWithStock();
    const s = h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 3, unit_price: 7500 }]);
    assert.equal((await push(shop.token, [{ table: 'sales', row: s }])).body.accepted.length, 1);

    const page = await pullAll(shop.token);
    assert.equal(page.changes.shops.length, 1);
    assert.equal(page.changes.products[0].id, shop.rice.id);
    assert.equal(page.changes.sales[0].items[0].quantity, 3);
    assert.equal(page.changes.users[0].is_owner, true);
    assert.equal(await stockOf(shop.rice.id), 47);

    const later = await pullAll(shop.token, page.cursor);
    assert.deepEqual(later.changes, {});
    assert.equal(later.cursor, page.cursor);
  });

  test('pull pages with hasMore and a cursor', async () => {
    const shop = await h.registerShop(api);
    const rows = Array.from({ length: 7 }, () => ({ table: 'products', row: h.product() }));
    await push(shop.token, rows);
    const first = (await api.get('/api/sync/pull?since=0&limit=5', shop.token)).body;
    assert.equal(first.hasMore, true);
    const second = (await api.get(`/api/sync/pull?since=${first.cursor}&limit=5`, shop.token)).body;
    const seen = [...(first.changes.products ?? []), ...(second.changes.products ?? [])].map((p) => p.id);
    assert.equal(new Set(seen).size, 7);
  });

  test('pushing the same rows twice is harmless (idempotent)', async () => {
    const shop = await shopWithStock();
    const s = h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 2, unit_price: 7500 }]);
    await push(shop.token, [{ table: 'sales', row: s }]);
    const again = await push(shop.token, [{ table: 'sales', row: s }]);
    assert.equal(again.body.accepted[0].result, 'unchanged');
    assert.equal(await stockOf(shop.rice.id), 48);
  });

  test('last write wins: an older edit never overwrites a newer one', async () => {
    const shop = await h.registerShop(api);
    const p = h.product({ updated_at: h.now(0) });
    await push(shop.token, [{ table: 'products', row: p }]);
    await push(shop.token, [{ table: 'products', row: { ...p, unit_price: 9000, updated_at: h.now(5000) } }]);
    const stale = await push(shop.token, [{ table: 'products', row: { ...p, unit_price: 100, updated_at: h.now(1000) } }]);
    assert.equal(stale.body.accepted[0].result, 'unchanged');
    const { rows } = await db.query('SELECT unit_price FROM products WHERE id = $1', [p.id]);
    assert.equal(rows[0].unit_price, 9000);
  });

  test('a bad row is rejected alone and does not block the others', async () => {
    const shop = await h.registerShop(api);
    const good = h.product();
    const res = await push(shop.token, [
      { table: 'products', row: { ...h.product(), unit_price: -5 } },
      { table: 'products', row: good },
      { table: 'sales', row: h.sale(shop.ownerId, [{ product_id: h.uuid(), quantity: 1, unit_price: 10 }]) },
    ]);
    assert.deepEqual(res.body.accepted.map((a) => a.id), [good.id]);
    assert.deepEqual(res.body.rejected.map((r) => r.code).sort(), ['MISSING_PARENT', 'VALIDATION']);
  });

  test('one shop cannot touch or reference another shop\'s records', async () => {
    const a = await shopWithStock();
    const b = await h.registerShop(api);
    const steal = await push(b.token, [{ table: 'products', row: { ...a.rice, unit_price: 1, updated_at: h.now(9000) } }]);
    assert.equal(steal.body.rejected[0].code, 'FORBIDDEN');
    const cross = await push(b.token, [{ table: 'sales', row: h.sale(b.ownerId, [{ product_id: a.rice.id, quantity: 1, unit_price: 1 }]) }]);
    assert.equal(cross.body.rejected[0].code, 'FORBIDDEN');
    const shopEdit = await push(b.token, [{ table: 'shops', row: { id: a.shopId } }]);
    assert.equal(shopEdit.body.rejected[0].code, 'FORBIDDEN');
  });

  test('the owner cannot be demoted or removed', async () => {
    const shop = await h.registerShop(api);
    const res = await push(shop.token, [{
      table: 'users',
      row: { id: shop.ownerId, full_name: 'Grace Uwase', role: 'attendant', pin_hash: h.hash('2580'), created_at: h.now(), updated_at: h.now(5000), deleted_at: null },
    }]);
    assert.equal(res.body.rejected[0].code, 'OWNER_PROTECTED');
  });

  test('the shop phone cannot be changed to another shop\'s number', async () => {
    const a = await h.registerShop(api);
    const b = await h.registerShop(api);
    const res = await push(b.token, [{
      table: 'shops',
      row: { id: b.shopId, shop_name: 'Shop B', phone: a.phone, location: null, tax_rate_bp: 0, low_stock_threshold: 5, currency: 'RWF', updated_at: h.now(5000) },
    }]);
    assert.equal(res.body.rejected[0].code, 'PHONE_TAKEN');
  });
});

describe('credit limit (objective 3)', () => {
  const creditSale = (shop, amountUnits, over = {}) =>
    h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: amountUnits, unit_price: 5000 }], { payment_method: 'credit', customer_id: shop.bosco.id, ...over });

  test('a credit sale within the limit is accepted and raises the balance', async () => {
    const shop = await shopWithStock();
    const res = await push(shop.token, [{ table: 'sales', row: creditSale(shop, 4) }]); // 20,000 = exactly the limit
    assert.equal(res.body.accepted.length, 1);
    assert.equal(await balanceOf(shop.bosco.id), 20000);
  });

  test('a credit sale above the limit is refused, the rest of the batch still syncs', async () => {
    const shop = await shopWithStock();
    const cash = h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 1, unit_price: 7500 }]);
    const tooBig = creditSale(shop, 5); // 25,000 > 20,000
    const res = await push(shop.token, [{ table: 'sales', row: tooBig }, { table: 'sales', row: cash }]);
    assert.deepEqual(res.body.accepted.map((a) => a.id), [cash.id]);
    assert.equal(res.body.rejected[0].id, tooBig.id);
    assert.equal(res.body.rejected[0].code, 'CREDIT_LIMIT_EXCEEDED');
    assert.equal(await balanceOf(shop.bosco.id), 0);
    // The refused sale left no lines behind and did not reduce stock.
    assert.equal((await db.query('SELECT count(*) AS n FROM sale_items WHERE sale_id = $1', [tooBig.id])).rows[0].n, 0);
    assert.equal(await stockOf(shop.rice.id), 49);
  });

  test('tax counts towards the limit', async () => {
    const shop = await shopWithStock();
    // 4 x 5,000 = 20,000 + 18% tax = 23,600 > 20,000
    const res = await push(shop.token, [{ table: 'sales', row: creditSale(shop, 4, { tax_rate_bp: 1800 }) }]);
    assert.equal(res.body.rejected[0]?.code, 'CREDIT_LIMIT_EXCEEDED');
  });

  test('opening balance and repayments are part of the balance', async () => {
    const shop = await h.registerShop(api);
    const rice = h.product();
    const c = h.customer({ credit_limit: 10000, opening_balance: 8000 });
    await push(shop.token, [{ table: 'products', row: rice }, { table: 'customers', row: c }]);
    const sale = (qty) => h.sale(shop.ownerId, [{ product_id: rice.id, quantity: qty, unit_price: 1000 }], { payment_method: 'credit', customer_id: c.id });
    assert.equal((await push(shop.token, [{ table: 'sales', row: sale(3) }])).body.rejected[0].code, 'CREDIT_LIMIT_EXCEEDED');
    await push(shop.token, [{ table: 'repayments', row: { id: h.uuid(), customer_id: c.id, user_id: shop.ownerId, amount: 5000, method: 'momo', note: null, created_at: h.now(), updated_at: h.now(), voided_at: null } }]);
    assert.equal((await push(shop.token, [{ table: 'sales', row: sale(3) }])).body.accepted.length, 1);
    assert.equal(await balanceOf(c.id), 6000);
  });

  test('two phones selling to the same customer at the same moment cannot both pass', async () => {
    const shop = await shopWithStock();
    const results = await Promise.all([
      push(shop.token, [{ table: 'sales', row: creditSale(shop, 3) }]), // 15,000
      push(shop.token, [{ table: 'sales', row: creditSale(shop, 3) }]), // 15,000
    ]);
    const accepted = results.reduce((n, r) => n + r.body.accepted.length, 0);
    assert.equal(accepted, 1);
    assert.equal(await balanceOf(shop.bosco.id), 15000);
  });

  test('the database refuses an over-limit sale even when written directly in SQL', async () => {
    const shop = await shopWithStock();
    const s = creditSale(shop, 5);
    await assert.rejects(
      require('../src/db').withTransaction(async (c) => {
        await c.query(
          `INSERT INTO sales (id, shop_id, user_id, customer_id, receipt_no, payment_method, tax_rate_bp, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'credit',0,now(),now())`,
          [s.id, shop.shopId, shop.ownerId, shop.bosco.id, s.receipt_no],
        );
        await c.query('INSERT INTO sale_items VALUES ($1, 1, $2, 5, 5000)', [s.id, shop.rice.id]);
      }),
      /CREDIT_LIMIT_EXCEEDED/,
    );
  });

  test('an admin can settle a refused sale by switching it to cash, or void it', async () => {
    const shop = await shopWithStock();
    const s = creditSale(shop, 5);
    assert.equal((await push(shop.token, [{ table: 'sales', row: s }])).body.rejected.length, 1);
    const asCash = await push(shop.token, [{ table: 'sales', row: { ...s, payment_method: 'cash', updated_at: h.now(1000) } }]);
    assert.equal(asCash.body.accepted.length, 1);

    const s2 = creditSale(shop, 4);
    await push(shop.token, [{ table: 'sales', row: s2 }]);
    assert.equal(await balanceOf(shop.bosco.id), 20000);
    await push(shop.token, [{ table: 'sales', row: { ...s2, voided_at: h.now(1000), updated_at: h.now(1000) } }]);
    assert.equal(await balanceOf(shop.bosco.id), 0);
    assert.equal(await stockOf(shop.rice.id), 45); // 50 - 5 (cash); the voided 4 went back
  });

  test('lowering a limit later does not make older sales impossible to edit', async () => {
    const shop = await shopWithStock();
    const s = creditSale(shop, 4);
    await push(shop.token, [{ table: 'sales', row: s }]);
    await push(shop.token, [{ table: 'customers', row: { ...shop.bosco, credit_limit: 1000, updated_at: h.now(1000) } }]);
    const touch = await push(shop.token, [{ table: 'sales', row: { ...s, updated_at: h.now(2000) } }]);
    assert.equal(touch.body.rejected.length, 0);
  });
});

describe('roles', () => {
  test('attendants record their own sales and repayments only', async () => {
    const shop = await shopWithStock();
    const att = await addAttendant(shop);
    const own = h.sale(att.id, [{ product_id: shop.rice.id, quantity: 1, unit_price: 7500 }]);
    const asOwner = h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 1, unit_price: 7500 }]);
    const res = await push(att.token, [
      { table: 'sales', row: own },
      { table: 'sales', row: asOwner },
      { table: 'products', row: h.product() },
      { table: 'customers', row: { ...shop.bosco, credit_limit: 999999, updated_at: h.now(5000) } },
    ]);
    assert.deepEqual(res.body.accepted.map((a) => a.id), [own.id]);
    assert.ok(res.body.rejected.every((r) => r.code === 'FORBIDDEN'));
    // The refused customer edit comes back with the cloud's copy, so the phone can undo it.
    const refusedEdit = res.body.rejected.find((r) => r.table === 'customers');
    assert.equal(refusedEdit.current.credit_limit, 20000);
  });

  test('attendants cannot void sales or read reports', async () => {
    const shop = await shopWithStock();
    const att = await addAttendant(shop);
    const s = h.sale(att.id, [{ product_id: shop.rice.id, quantity: 1, unit_price: 7500 }]);
    await push(att.token, [{ table: 'sales', row: s }]);
    const v = await push(att.token, [{ table: 'sales', row: { ...s, voided_at: h.now(), updated_at: h.now(1000) } }]);
    assert.equal(v.body.rejected[0].code, 'FORBIDDEN');
    assert.equal((await api.get('/api/reports/debtors', att.token)).status, 403);
  });

  test('removing a staff member cancels their login straight away', async () => {
    const shop = await shopWithStock();
    const att = await addAttendant(shop);
    await push(shop.token, [{ table: 'users', row: { id: att.id, full_name: 'Eric Mugisha', role: 'attendant', pin_hash: h.hash('1357'), created_at: h.now(), updated_at: h.now(5000), deleted_at: h.now(5000) } }]);
    const res = await api.get('/api/sync/pull', att.token);
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'USER_REMOVED');
  });
});

describe('reports', () => {
  test('summary, debtors and low stock match the data', async () => {
    const shop = await shopWithStock({ taxRateBp: 1800 });
    await push(shop.token, [
      { table: 'sales', row: h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 2, unit_price: 7500 }], { tax_rate_bp: 1800 }) }, // 15,000 + 2,700
      { table: 'sales', row: h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 1, unit_price: 2525 }], { tax_rate_bp: 1800, payment_method: 'momo' }) }, // 2,525 + 455 (454.5 rounds up)
      { table: 'sales', row: h.sale(shop.ownerId, [{ product_id: shop.rice.id, quantity: 1, unit_price: 10000 }], { payment_method: 'credit', customer_id: shop.bosco.id }) },
      { table: 'stock_adjustments', row: { id: h.uuid(), product_id: shop.rice.id, user_id: shop.ownerId, quantity: -44, reason: 'damaged', created_at: h.now() } },
    ]);
    const sum = (await api.get(`/api/reports/summary?from=${encodeURIComponent(h.now(-3600000))}&to=${encodeURIComponent(h.now(3600000))}`, shop.token)).body;
    assert.equal(sum.totals.sales_count, 3);
    assert.equal(sum.totals.cash, 17700);
    assert.equal(sum.totals.momo, 2980);
    assert.equal(sum.totals.credit, 10000);
    assert.equal(sum.totals.total, 30680);
    assert.equal(sum.top_products[0].quantity, 4);
    assert.equal(sum.by_day.reduce((n, d) => n + d.sales_count, 0), 3);

    const debt = (await api.get('/api/reports/debtors', shop.token)).body;
    assert.equal(debt.total_outstanding, 10000);
    assert.equal(debt.customers[0].full_name, 'Jean Bosco');

    const low = (await api.get('/api/reports/low-stock', shop.token)).body;
    assert.equal(low.products[0].stock_qty, 2); // 50 - 4 sold - 44 damaged
  });
});

describe('documentation', () => {
  test('every route is in the OpenAPI spec, and nothing else', async () => {
    const spec = (await api.get('/api/openapi.json')).body;
    const documented = new Set(Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`)));
    const routers = { '/api/auth': require('../src/routes/authRoutes'), '/api/sync': require('../src/routes/syncRoutes'), '/api/reports': require('../src/routes/reportRoutes') };
    const actual = new Set(['GET /api/health']);
    for (const [prefix, r] of Object.entries(routers)) {
      for (const layer of r.stack) {
        if (layer.route) for (const m of Object.keys(layer.route.methods)) actual.add(`${m.toUpperCase()} ${prefix}${layer.route.path}`);
      }
    }
    assert.deepEqual([...actual].sort(), [...documented].sort());
    assert.equal((await api.get('/api/health')).body.database, 'up');
  });
});
