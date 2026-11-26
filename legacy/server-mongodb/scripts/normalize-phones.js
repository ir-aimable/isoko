// One-time clean-up: store every shop and customer phone as +2507… (see src/phone.js).
//
//   node scripts/normalize-phones.js           -> dry run: shows what would change, writes nothing
//   node scripts/normalize-phones.js --apply   -> makes the changes
//
// Stops without writing anything if two shops would end up with the same number.
// Changed records get a new sync revision so phones download the new spelling.
const { connect, close, col, nextRev } = require('../src/db');
const { normalizePhone } = require('../src/phone');

const APPLY = process.argv.includes('--apply');
const mask = (p) => (p ? `${String(p).slice(0, -4).replace(/\d/g, '•')}${String(p).slice(-4)}` : p);

async function main() {
  await connect();
  const merchants = await col('merchants').find({}, { projection: { phone: 1, shop_name: 1 } }).toArray();

  const changes = [];
  const invalid = [];
  const byNumber = new Map();
  for (const m of merchants) {
    const normalized = normalizePhone(m.phone);
    if (!normalized) {
      invalid.push(m);
      continue;
    }
    if (!byNumber.has(normalized)) byNumber.set(normalized, []);
    byNumber.get(normalized).push(m);
    if (normalized !== m.phone) changes.push({ m, normalized });
  }

  console.log(`Shops: ${merchants.length}. To normalise: ${changes.length}. Unreadable numbers: ${invalid.length}.`);
  for (const { m, normalized } of changes) console.log(`  ${m.shop_name}: ${mask(m.phone)} -> ${mask(normalized)}`);
  for (const m of invalid) console.log(`  LEFT AS IS (not a valid number): ${m.shop_name}: ${mask(m.phone)}`);

  const clashes = [...byNumber.entries()].filter(([, list]) => list.length > 1);
  if (clashes.length) {
    console.log('\nSTOPPED: these shops would share one number. Nothing was changed.');
    for (const [num, list] of clashes) console.log(`  ${mask(num)}: ${list.map((s) => s.shop_name).join(' | ')}`);
    process.exitCode = 2;
    return;
  }

  const customers = await col('customers').find({ phone: { $nin: [null, ''] } }, { projection: { phone: 1, merchant_id: 1 } }).toArray();
  const customerChanges = customers
    .map((c) => ({ c, normalized: normalizePhone(c.phone) }))
    .filter(({ c, normalized }) => normalized && normalized !== c.phone);
  console.log(`Customers with a phone: ${customers.length}. To normalise: ${customerChanges.length}.`);

  if (!APPLY) {
    console.log('\nDry run only. Run again with --apply to make these changes.');
    return;
  }

  for (const { m, normalized } of changes) {
    // eslint-disable-next-line no-await-in-loop
    await col('merchants').updateOne({ _id: m._id }, { $set: { phone: normalized, rev: await nextRev(m._id) } });
  }
  for (const { c, normalized } of customerChanges) {
    // eslint-disable-next-line no-await-in-loop
    await col('customers').updateOne({ _id: c._id }, { $set: { phone: normalized, rev: await nextRev(c.merchant_id) } });
  }
  console.log(`\nDone: ${changes.length} shop(s) and ${customerChanges.length} customer(s) updated.`);
}

main()
  .catch((err) => {
    console.error('Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(close);
