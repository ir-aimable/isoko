const { z } = require('zod');
const { normalizePhone } = require('./phone');

// Every table the phone synchronises: the shape a pushed row must have, which
// columns it may write, and who may write it. PostgreSQL checks the rest
// (types, foreign keys, the credit limit) in db/migrations/001_schema.sql.
//
//  mode 'lww'    rows are created and edited; the newest updated_at wins
//  mode 'append' rows are history: created once, never changed (a void is the only edit)
//  adminOnly     attendants may not push this table at all

const uuid = z.string().uuid();
const iso = z.string().datetime({ offset: true });
const money = z.number().int().safe();
const name = z.string().trim().min(1).max(120);
const bcryptHash = z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, 'must be a bcrypt hash');

const shopPhone = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid phone number' });
    return z.NEVER;
  }
  return phone;
});
// A customer's phone is only for calls and SMS: normalise it when possible, never reject the customer for it.
const customerPhone = z
  .string()
  .max(20)
  .nullish()
  .transform((v) => (v ? normalizePhone(v) ?? v.trim() : null));

const SYNC_TABLES = {
  shops: {
    mode: 'lww',
    adminOnly: true,
    columns: ['shop_name', 'phone', 'location', 'tax_rate_bp', 'low_stock_threshold', 'currency', 'recovery_hash', 'updated_at'],
    schema: z.object({
      id: uuid,
      shop_name: z.string().trim().min(2).max(120),
      phone: shopPhone,
      location: z.string().trim().max(160).nullish().transform((v) => v || null),
      tax_rate_bp: z.number().int().min(0).max(10000),
      low_stock_threshold: z.number().int().min(0),
      currency: z.string().length(3),
      recovery_hash: bcryptHash.nullish(),
      updated_at: iso,
    }),
  },
  users: {
    mode: 'lww',
    adminOnly: true,
    columns: ['full_name', 'role', 'pin_hash', 'created_at', 'updated_at', 'deleted_at'],
    schema: z.object({
      id: uuid,
      full_name: z.string().trim().min(2).max(120),
      role: z.enum(['admin', 'attendant']),
      pin_hash: bcryptHash,
      created_at: iso,
      updated_at: iso,
      deleted_at: iso.nullish(),
    }),
  },
  products: {
    mode: 'lww',
    adminOnly: true,
    columns: ['name', 'barcode', 'unit_price', 'created_at', 'updated_at', 'deleted_at'],
    schema: z.object({
      id: uuid,
      name,
      barcode: z.string().trim().max(64).nullish().transform((v) => v || null),
      unit_price: money.positive(),
      created_at: iso,
      updated_at: iso,
      deleted_at: iso.nullish(),
    }),
  },
  stock_adjustments: {
    mode: 'append',
    adminOnly: true,
    columns: ['product_id', 'user_id', 'quantity', 'reason', 'created_at'],
    schema: z.object({
      id: uuid,
      product_id: uuid,
      user_id: uuid,
      quantity: z.number().int().refine((n) => n !== 0, 'must not be 0'),
      reason: z.enum(['opening', 'restock', 'correction', 'damaged']),
      created_at: iso,
    }),
  },
  customers: {
    mode: 'lww',
    adminOnly: true,
    columns: ['full_name', 'phone', 'credit_limit', 'opening_balance', 'created_at', 'updated_at', 'deleted_at'],
    schema: z.object({
      id: uuid,
      full_name: name,
      phone: customerPhone,
      credit_limit: money.min(0),
      opening_balance: money.min(0),
      created_at: iso,
      updated_at: iso,
      deleted_at: iso.nullish(),
    }),
  },
  sales: {
    mode: 'append',
    columns: ['user_id', 'customer_id', 'receipt_no', 'payment_method', 'tax_rate_bp', 'created_at', 'updated_at', 'voided_at'],
    // What an admin may change later: void it, or settle it another way.
    editable: ['customer_id', 'payment_method', 'updated_at', 'voided_at'],
    schema: z.object({
      id: uuid,
      user_id: uuid,
      customer_id: uuid.nullish(),
      receipt_no: z.string().min(1).max(20),
      payment_method: z.enum(['cash', 'momo', 'credit']),
      tax_rate_bp: z.number().int().min(0).max(10000),
      created_at: iso,
      updated_at: iso,
      voided_at: iso.nullish(),
      items: z
        .array(
          z.object({
            line_no: z.number().int().min(1).max(999),
            product_id: uuid,
            quantity: z.number().int().positive(),
            unit_price: money.min(0),
          }),
        )
        .min(1)
        .max(200),
    }),
  },
  repayments: {
    mode: 'append',
    columns: ['customer_id', 'user_id', 'amount', 'method', 'note', 'created_at', 'updated_at', 'voided_at'],
    editable: ['updated_at', 'voided_at'],
    schema: z.object({
      id: uuid,
      customer_id: uuid,
      user_id: uuid,
      amount: money.positive(),
      method: z.enum(['cash', 'momo']),
      note: z.string().trim().max(200).nullish().transform((v) => v || null),
      created_at: iso,
      updated_at: iso,
      voided_at: iso.nullish(),
    }),
  },
};

// Parents before children, so a batch can carry a new product and its first sale.
const PUSH_ORDER = ['shops', 'users', 'products', 'customers', 'stock_adjustments', 'sales', 'repayments'];

module.exports = { SYNC_TABLES, PUSH_ORDER };
