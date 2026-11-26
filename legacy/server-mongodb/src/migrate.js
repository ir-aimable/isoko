const { connect, getDb, close } = require('./db');

// Creates collections and indexes. Safe to run repeatedly.
const INDEXES = {
  merchants: [{ key: { phone: 1 }, unique: true }, { key: { rev: 1 } }],
  users: [{ key: { merchant_id: 1, rev: 1 } }],
  products: [{ key: { merchant_id: 1, rev: 1 } }, { key: { merchant_id: 1, barcode: 1 } }],
  customers: [{ key: { merchant_id: 1, rev: 1 } }],
  sales: [{ key: { merchant_id: 1, rev: 1 } }, { key: { merchant_id: 1, created_at: 1 } }, { key: { customer_id: 1 } }],
  sale_items: [{ key: { merchant_id: 1, rev: 1 } }, { key: { sale_id: 1 } }],
  repayments: [{ key: { merchant_id: 1, rev: 1 } }, { key: { customer_id: 1 } }],
  counters: [],
};

async function migrate() {
  const db = getDb();
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const [name, indexes] of Object.entries(INDEXES)) {
    if (!existing.has(name)) await db.createCollection(name);
    if (indexes.length) await db.collection(name).createIndexes(indexes);
  }
  console.log('Database collections and indexes are up to date.');
}

if (require.main === module) {
  connect()
    .then(migrate)
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exitCode = 1;
    })
    .finally(close);
}

module.exports = { migrate };
