const express = require('express');
const { z } = require('zod');
const { col, nextRev, toApi, withTransaction } = require('../db');
const { requireAuth } = require('../auth');
const { SYNC_TABLES, PUSH_ORDER, DATE_FIELDS } = require('../syncTables');
const { phoneVariants } = require('../phone');

const router = express.Router();
router.use(requireAuth);

const MAX_PUSH = 1000;
const DEFAULT_PULL_LIMIT = 500;

const pushSchema = z.object({
  changes: z
    .array(
      z.object({
        table: z.enum(PUSH_ORDER),
        row: z.record(z.any()),
      }),
    )
    .max(MAX_PUSH),
});

/** Role rules checked before the row shape. Returns a reason, or null if allowed. */
function roleRejection(table, row, auth) {
  const isAdmin = auth.role === 'admin';
  if (SYNC_TABLES[table].adminOnly && !isAdmin) return 'Only the merchant admin can change this record';
  if (!isAdmin && row.deleted_at) return 'Sales attendants cannot delete records';
  if (table === 'merchants' && row.id !== auth.merchantId) return 'Cannot change another shop';
  if ((table === 'sales' || table === 'repayments') && !isAdmin && row.user_id && row.user_id !== auth.userId) {
    return 'Attendants can only record their own transactions';
  }
  return null;
}

/** Validated row -> document fields (no _id), with ISO strings turned into Dates. */
function toFields(data) {
  const { id: _ignored, ...fields } = data;
  for (const f of DATE_FIELDS) {
    if (typeof fields[f] === 'string') fields[f] = new Date(fields[f]);
    else if (f === 'deleted_at' && fields[f] === undefined) fields[f] = null;
  }
  return fields;
}

/**
 * Upsert one row with last-write-wins on updated_at.
 * Returns 'inserted' | 'updated' | 'skipped', or { rejected: reason }.
 */
async function upsertRow(session, table, data, auth) {
  const c = col(table);
  const isMerchant = table === 'merchants';
  const fields = toFields(data);

  const existing = await c.findOne({ _id: data.id }, { session, projection: { merchant_id: 1, updated_at: 1 } });
  if (existing) {
    const owner = isMerchant ? existing._id : existing.merchant_id;
    if (owner !== auth.merchantId) return { rejected: 'Record belongs to another shop' };
    if (auth.role !== 'admin') return 'skipped'; // attendants create, never edit
    if (existing.updated_at >= fields.updated_at) return 'skipped'; // stored copy is newer
  }

  // Each shop's phone number is its login: never let it collide with another shop's.
  if (isMerchant && fields.phone) {
    const clash = await c.findOne(
      { phone: { $in: phoneVariants(fields.phone) }, _id: { $ne: data.id } },
      { session, projection: { _id: 1 } },
    );
    if (clash) return { rejected: 'This phone number is already used by another shop' };
  }

  fields.rev = await nextRev(auth.merchantId, session);
  if (!isMerchant) fields.merchant_id = auth.merchantId;

  if (existing) {
    await c.updateOne({ _id: data.id }, { $set: fields }, { session });
    return 'updated';
  }
  await c.insertOne({ _id: data.id, ...fields }, { session });
  return 'inserted';
}

// FR-13: device pushes its queued (outbox) records.
router.post('/push', async (req, res, next) => {
  const parsed = pushSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid push payload', details: parsed.error.flatten() });
  }

  const changes = [...parsed.data.changes].sort(
    (a, b) => PUSH_ORDER.indexOf(a.table) - PUSH_ORDER.indexOf(b.table),
  );

  try {
    const outcome = await withTransaction(async (session) => {
      const accepted = [];
      const rejected = [];
      for (const { table, row } of changes) {
        const roleReason = roleRejection(table, row, req.auth);
        if (roleReason) {
          rejected.push({ table, id: row.id, reason: roleReason });
          continue;
        }
        // A bad row is rejected on its own so it cannot block the rest of the queue.
        const valid = SYNC_TABLES[table].schema.safeParse(row);
        if (!valid.success) {
          const issue = valid.error.issues[0];
          rejected.push({ table, id: row.id, reason: `${issue.path.join('.')}: ${issue.message}` });
          continue;
        }

        // eslint-disable-next-line no-await-in-loop
        const result = await upsertRow(session, table, valid.data, req.auth);
        if (result.rejected) {
          rejected.push({ table, id: row.id, reason: result.rejected });
          continue;
        }

        // A brand-new sale line reduces cloud stock. The new rev sends the new
        // stock level down to every other phone on its next pull.
        if (table === 'sale_items' && result === 'inserted' && valid.data.product_id && !valid.data.deleted_at) {
          // eslint-disable-next-line no-await-in-loop
          const rev = await nextRev(req.auth.merchantId, session);
          // eslint-disable-next-line no-await-in-loop
          await col('products').updateOne(
            { _id: valid.data.product_id, merchant_id: req.auth.merchantId },
            { $inc: { stock_qty: -valid.data.quantity }, $set: { rev } },
            { session },
          );
        }
        // Rows skipped by last-write-wins still count as delivered.
        accepted.push({ table, id: row.id });
      }
      return { accepted, rejected };
    });
    return res.json(outcome);
  } catch (err) {
    return next(err);
  }
});

// FR-13: device pulls everything that changed since its cursor.
router.get('/pull', async (req, res, next) => {
  const since = Number(req.query.since || 0);
  const limit = Math.min(Number(req.query.limit || DEFAULT_PULL_LIMIT), 2000);
  if (!Number.isFinite(since) || since < 0 || !Number.isFinite(limit) || limit < 1) {
    return res.status(400).json({ error: 'since and limit must be non-negative numbers' });
  }

  try {
    const all = [];
    for (const table of PUSH_ORDER) {
      const filter = table === 'merchants'
        ? { _id: req.auth.merchantId, rev: { $gt: since } }
        : { merchant_id: req.auth.merchantId, rev: { $gt: since } };
      // eslint-disable-next-line no-await-in-loop
      const docs = await col(table).find(filter).sort({ rev: 1 }).limit(limit).toArray();
      for (const doc of docs) all.push({ table, row: toApi(doc) });
    }

    all.sort((a, b) => a.row.rev - b.row.rev);
    const page = all.slice(0, limit);
    const cursor = page.length ? page[page.length - 1].row.rev : since;

    const changes = {};
    for (const { table, row } of page) {
      (changes[table] ||= []).push(row);
    }
    return res.json({ changes, cursor, hasMore: all.length > limit });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
