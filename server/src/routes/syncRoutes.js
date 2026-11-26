const express = require('express');
const { z } = require('zod');
const { query, withTransaction } = require('../db');
const { requireAuth } = require('../auth');
const { SYNC_TABLES, PUSH_ORDER } = require('../syncTables');
const { rowFor } = require('../rows');

const router = express.Router();
router.use(requireAuth);

const MAX_PUSH = 500;
const DEFAULT_PULL_LIMIT = 500;

/** A change the server refuses. The phone keeps the row and shows the reason. */
class Rejection extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const pushSchema = z.object({
  changes: z.array(z.object({ table: z.enum(PUSH_ORDER), row: z.record(z.any()) })).max(MAX_PUSH),
});

/** Who may push what. Throws a Rejection, or returns quietly if allowed. */
function checkRole(table, row, auth) {
  const isAdmin = auth.role === 'admin';
  if (SYNC_TABLES[table].adminOnly && !isAdmin) throw new Rejection('FORBIDDEN', 'Only the shop admin can change this record');
  if (table === 'shops' && row.id !== auth.shopId) throw new Rejection('FORBIDDEN', 'Cannot change another shop');
  if (!isAdmin && (row.voided_at || row.deleted_at)) throw new Rejection('FORBIDDEN', 'Sales attendants cannot void or delete records');
  if (!isAdmin && (table === 'sales' || table === 'repayments') && row.user_id !== auth.userId) {
    throw new Rejection('FORBIDDEN', 'Attendants can only record their own transactions');
  }
}

/** PostgreSQL error -> rejection code the phone understands, or null for a real server fault. */
function rejectionFor(err) {
  if (err instanceof Rejection) return err;
  switch (err.code) {
    case 'P0001':
      return new Rejection('CREDIT_LIMIT_EXCEEDED', 'This credit sale would take the customer over their credit limit');
    case 'P0002':
      return new Rejection('FORBIDDEN', 'The record refers to another shop');
    case 'P0003':
      return new Rejection('IMMUTABLE', 'This record cannot be changed');
    case '23503':
      return new Rejection('MISSING_PARENT', 'A related record (product, customer or staff) is missing on the server');
    case '23505':
      if (err.constraint === 'shops_phone_key') return new Rejection('PHONE_TAKEN', 'This phone number is already used by another shop');
      if (err.constraint === 'receipt_unique') return new Rejection('DUPLICATE_RECEIPT', 'Receipt number already used');
      return new Rejection('DUPLICATE', 'Duplicate record');
    case '23514':
      if (err.constraint === 'owner_is_admin' || err.constraint === 'owner_not_deleted') {
        return new Rejection('OWNER_PROTECTED', 'The shop owner must stay an admin and cannot be removed');
      }
      return new Rejection('VALIDATION', `Value not allowed (${err.constraint})`);
    default:
      if (/^22/.test(err.code || '')) return new Rejection('VALIDATION', err.message);
      return null;
  }
}

async function insertRow(c, table, cols, values) {
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  await c.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`, values);
}

/** Applies one validated row. Returns 'inserted' | 'updated' | 'unchanged'. */
async function applyChange(c, table, data, auth) {
  const def = SYNC_TABLES[table];
  const ownerCol = table === 'shops' ? 'id' : 'shop_id';
  const existing = (
    await c.query(
      `SELECT ${ownerCol} AS owner${table === 'stock_adjustments' ? '' : ', updated_at'} FROM ${table} WHERE id = $1 FOR UPDATE`,
      [data.id],
    )
  ).rows[0];

  if (existing) {
    if (existing.owner !== auth.shopId) throw new Rejection('FORBIDDEN', 'Record belongs to another shop');
    if (auth.role !== 'admin') return 'unchanged'; // attendants create, never edit
    const cols = def.mode === 'lww' ? def.columns : def.editable;
    if (!cols) return 'unchanged'; // pure history (stock adjustments)
    // Last write wins: an older copy never overwrites a newer one.
    if (existing.updated_at && existing.updated_at.getTime() >= Date.parse(data.updated_at)) return 'unchanged';

    const sets = cols.map((col, i) => `${col} = $${i + 2}`);
    if (table === 'users') sets.push('pin_changed_at = CASE WHEN pin_hash <> $' + (cols.indexOf('pin_hash') + 2) + ' THEN now() ELSE pin_changed_at END');
    await c.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1`, [data.id, ...cols.map((col) => data[col] ?? null)]);
    return 'updated';
  }

  if (table === 'shops') throw new Rejection('NOT_REGISTERED', 'Register the shop before syncing it');

  await insertRow(c, table, ['id', 'shop_id', ...def.columns], [data.id, auth.shopId, ...def.columns.map((col) => data[col] ?? null)]);
  if (table === 'sales') {
    for (const item of data.items) {
      // eslint-disable-next-line no-await-in-loop
      await insertRow(c, 'sale_items', ['sale_id', 'line_no', 'product_id', 'quantity', 'unit_price'],
        [data.id, item.line_no, item.product_id, item.quantity, item.unit_price]);
    }
  }
  return 'inserted';
}

// The phone pushes its queued (outbox) records. Each record is applied in its
// own savepoint: a refused record (e.g. a credit sale over the limit) is
// reported back on its own and never blocks the rest of the queue.
router.post('/push', async (req, res, next) => {
  const parsed = pushSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', error: 'Invalid push payload', details: parsed.error.flatten() });

  const changes = [...parsed.data.changes].sort((a, b) => PUSH_ORDER.indexOf(a.table) - PUSH_ORDER.indexOf(b.table));

  try {
    const outcome = await withTransaction(async (c) => {
      const accepted = [];
      const rejected = [];
      for (const { table, row } of changes) {
        const id = typeof row.id === 'string' ? row.id : null;
        try {
          checkRole(table, row, req.auth);
          const valid = SYNC_TABLES[table].schema.safeParse(row);
          if (!valid.success) {
            const issue = valid.error.issues[0];
            throw new Rejection('VALIDATION', `${issue.path.join('.')}: ${issue.message}`);
          }
          await c.query('SAVEPOINT change');
          try {
            const result = await applyChange(c, table, valid.data, req.auth);
            // Run the deferred checks (the credit limit) now, for this record alone.
            await c.query('SET CONSTRAINTS ALL IMMEDIATE');
            await c.query('SET CONSTRAINTS ALL DEFERRED');
            await c.query('RELEASE SAVEPOINT change');
            accepted.push({ table, id, result });
          } catch (err) {
            await c.query('ROLLBACK TO SAVEPOINT change');
            await c.query('SET CONSTRAINTS ALL DEFERRED');
            throw err;
          }
        } catch (err) {
          const rejection = rejectionFor(err);
          if (!rejection) throw err;
          const entry = { table, id, code: rejection.code, reason: rejection.message };
          // For an edit the cloud refused, send back the cloud's copy so the phone can undo its local change.
          if (SYNC_TABLES[table].mode === 'lww' && id && /^[0-9a-f-]{36}$/i.test(id)) {
            const owner = table === 'shops' ? 'id' : 'shop_id';
            const { rows } = await c.query(`SELECT * FROM ${table} WHERE id = $1 AND ${owner} = $2`, [id, req.auth.shopId]);
            if (rows[0]) entry.current = rowFor(table, rows[0]);
          }
          rejected.push(entry);
        }
      }
      return { accepted, rejected };
    });
    return res.json(outcome);
  } catch (err) {
    return next(err);
  }
});

// The phone pulls every change after its cursor, oldest first.
router.get('/pull', async (req, res, next) => {
  const since = Number(req.query.since ?? 0);
  const limit = Math.min(Number(req.query.limit ?? DEFAULT_PULL_LIMIT), 2000);
  if (!Number.isInteger(since) || since < 0 || !Number.isInteger(limit) || limit < 1) {
    return res.status(400).json({ code: 'VALIDATION', error: 'since and limit must be non-negative integers' });
  }
  const shopId = req.auth.shopId;

  try {
    const all = [];
    for (const table of PUSH_ORDER) {
      const owner = table === 'shops' ? 'id' : 'shop_id';
      // eslint-disable-next-line no-await-in-loop
      const { rows } = await query(`SELECT * FROM ${table} WHERE ${owner} = $1 AND rev > $2 ORDER BY rev LIMIT $3`, [shopId, since, limit]);
      for (const r of rows) all.push({ table, row: rowFor(table, r) });
    }
    all.sort((a, b) => a.row.rev - b.row.rev);
    const page = all.slice(0, limit);

    // Sales travel with their lines.
    const saleIds = page.filter((ch) => ch.table === 'sales').map((ch) => ch.row.id);
    if (saleIds.length) {
      const { rows } = await query(
        'SELECT sale_id, line_no, product_id, quantity, unit_price FROM sale_items WHERE sale_id = ANY($1) ORDER BY sale_id, line_no',
        [saleIds],
      );
      const bySale = new Map();
      for (const { sale_id: saleId, ...item } of rows) {
        if (!bySale.has(saleId)) bySale.set(saleId, []);
        bySale.get(saleId).push(item);
      }
      for (const ch of page) if (ch.table === 'sales') ch.row.items = bySale.get(ch.row.id) ?? [];
    }

    const changes = {};
    for (const { table, row } of page) (changes[table] ||= []).push(row);
    return res.json({ changes, cursor: page.length ? page[page.length - 1].row.rev : since, hasMore: all.length > limit });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
