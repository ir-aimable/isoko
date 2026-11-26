// Starts a throwaway PostgreSQL (embedded-postgres: a real postgres binary, no
// Docker needed) and the API on a random port. Set TEST_DATABASE_URL to use an
// existing EMPTY database instead.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.AUTH_RATE_LIMIT = '1000';
process.env.DATABASE_SSL = 'false';

let pg = null;
let server = null;
let dataDir = null;

async function startStack() {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const EmbeddedPostgres = require('embedded-postgres').default;
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'isoko-pg-'));
    const port = 20000 + Math.floor(Math.random() * 20000);
    pg = new EmbeddedPostgres({ databaseDir: dataDir, user: 'postgres', password: 'test', port, persistent: false, onLog: () => {}, onError: () => {} });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('isoko_test');
    url = `postgres://postgres:test@127.0.0.1:${port}/isoko_test`;
  }
  const db = require('../src/db');
  db.connect(url);
  const { rows } = await db.query("SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = 'public'");
  if (rows[0].n > 0 && process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL must point at an EMPTY database');
  await require('../src/migrate').migrate({ quiet: true });
  const { createApp } = require('../src/app');
  server = await new Promise((resolve) => {
    const s = createApp().listen(0, () => resolve(s));
  });
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, db };
}

async function stopStack() {
  if (server) await new Promise((r) => server.close(r));
  await require('../src/db').close();
  if (pg) await pg.stop();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
}

function client(baseUrl) {
  async function call(method, url, body, token) {
    const res = await fetch(baseUrl + url, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  return {
    get: (url, token) => call('GET', url, undefined, token),
    post: (url, body, token) => call('POST', url, body, token),
  };
}

const uuid = () => crypto.randomUUID();
const now = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const hash = (s) => bcrypt.hashSync(s, 4);

let phoneSeq = 0;
/** A unique valid Rwandan mobile number per call. */
function nextPhone() {
  phoneSeq += 1;
  return `078${String(1000000 + phoneSeq).slice(-7)}`;
}

/** Registers a shop and returns ids + owner token. */
async function registerShop(api, { pin = '2580', taxRateBp = 0 } = {}) {
  const shopId = uuid();
  const ownerId = uuid();
  const phone = nextPhone();
  const res = await api.post('/api/auth/register', {
    shop: { id: shopId, shop_name: 'Mama Grace Groceries', phone, tax_rate_bp: taxRateBp, recovery_hash: hash('ABCDEFGH2345') },
    owner: { id: ownerId, full_name: 'Grace Uwase' },
    pin,
  });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return { shopId, ownerId, phone, token: res.body.token, pin };
}

const product = (over = {}) => ({ id: uuid(), name: 'Rice 5kg', barcode: null, unit_price: 7500, created_at: now(), updated_at: now(), deleted_at: null, ...over });
const customer = (over = {}) => ({ id: uuid(), full_name: 'Jean Bosco', phone: '0788000111', credit_limit: 20000, opening_balance: 0, created_at: now(), updated_at: now(), deleted_at: null, ...over });
const sale = (userId, items, over = {}) => ({
  id: uuid(), user_id: userId, customer_id: null, receipt_no: `R-${uuid().slice(0, 8)}`, payment_method: 'cash', tax_rate_bp: 0,
  created_at: now(), updated_at: now(), voided_at: null,
  items: items.map((it, i) => ({ line_no: i + 1, ...it })),
  ...over,
});

module.exports = { startStack, stopStack, client, uuid, now, hash, registerShop, nextPhone, product, customer, sale };
