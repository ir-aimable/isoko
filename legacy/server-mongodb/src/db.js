const dns = require('node:dns');
const { MongoClient } = require('mongodb');
const config = require('./config');

// mongodb+srv:// needs an SRV DNS lookup. On some Windows setups Node's resolver
// points at a local address that refuses SRV queries ("querySrv ECONNREFUSED").
// DNS_SERVERS=8.8.8.8,1.1.1.1 makes Node use those servers instead.
if (config.dnsServers.length) dns.setServers(config.dnsServers);

// MongoDB Atlas (or any replica set - transactions need one).
//
// Sync design
//  * _id is the UUID generated on the phone, so a record created offline keeps
//    the same identity after it reaches the cloud.
//  * updated_at is the device time of the last edit; pushes use last-write-wins.
//  * rev is a per-shop counter, incremented inside the same transaction as the
//    write. Every write in a shop touches the same counter document, so two
//    transactions for one shop can never commit out of order. Phones pull
//    "everything with rev > my cursor", independent of phone clocks.
//  * deleted_at is a soft delete so deletions reach other phones.
//  * Customer debt is NOT stored. It is opening_balance + credit sales -
//    repayments, so two phones selling to one customer offline never
//    overwrite each other's balance.

let client = null;
let db = null;

async function connect(url = config.databaseUrl) {
  if (db) return db;
  client = new MongoClient(url, { serverSelectionTimeoutMS: 15000, appName: 'mpos-server' });
  await client.connect();
  db = client.db(); // database name comes from the connection string
  return db;
}

function getDb() {
  if (!db) throw new Error('Database not connected. Call connect() first.');
  return db;
}

function col(name) {
  return getDb().collection(name);
}

async function withTransaction(fn) {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** Next sync revision number for one shop. */
async function nextRev(merchantId, session) {
  const doc = await col('counters').findOneAndUpdate(
    { _id: `rev:${merchantId}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  );
  return doc.seq;
}

/** Convert a stored document into the API shape ({ id, ...fields }). */
function toApi(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: _id, ...rest };
}

async function close() {
  if (client) await client.close();
  client = null;
  db = null;
}

module.exports = { connect, getDb, col, withTransaction, nextRev, toApi, close };
