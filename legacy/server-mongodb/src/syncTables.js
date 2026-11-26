const { z } = require('zod');
const { normalizePhone } = require('./phone');

// The shop phone is its login, so it must be a valid number (stored as +2507…).
const shopPhone = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid phone number' });
    return z.NEVER;
  }
  return phone;
});
// A customer's phone is only for calls and SMS: normalise it when possible but never
// reject the customer (that would strand their credit sales).
const customerPhone = z
  .string()
  .max(20)
  .nullish()
  .transform((value) => (value ? normalizePhone(value) ?? value.trim() : value));

// Every collection the mobile app synchronises, with the shape each pushed row
// must have. MongoDB does not enforce types, so this is where bad data stops.
//  adminOnly:      only the merchant admin may push changes
//  (other tables): sales attendants may create new rows but never edit/delete

const id = z.string().uuid();
const iso = z.string().datetime();
const money = z.number().finite();
const name = z.string().trim().min(1).max(160);

const base = {
  id,
  updated_at: iso,
  deleted_at: iso.nullish(),
};

const SYNC_TABLES = {
  merchants: {
    adminOnly: true,
    schema: z.object({
      ...base,
      shop_name: name,
      owner_name: name,
      phone: shopPhone,
      location: z.string().max(160).nullish(),
      tax_rate: z.number().min(0).max(100),
      low_stock_threshold: z.number().int().min(0),
      currency: z.string().min(1).max(8),
      // FR-15: hash of the owner's recovery code (never the code itself).
      recovery_hash: z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, 'recovery_hash must be a bcrypt hash').nullish(),
    }),
  },
  users: {
    adminOnly: true,
    schema: z.object({
      ...base,
      name,
      role: z.enum(['admin', 'attendant']),
      pin_hash: z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, 'pin_hash must be a bcrypt hash'),
    }),
  },
  products: {
    adminOnly: true,
    schema: z.object({
      ...base,
      name,
      barcode: z.string().max(64).nullish(),
      price: money.min(0),
      stock_qty: z.number().int(),
    }),
  },
  customers: {
    adminOnly: true,
    schema: z.object({
      ...base,
      name,
      phone: customerPhone,
      credit_ceiling: money.min(0),
      opening_balance: money,
    }),
  },
  sales: {
    schema: z.object({
      ...base,
      user_id: id.nullish(),
      customer_id: id.nullish(),
      receipt_no: z.string().min(1).max(40),
      subtotal: money,
      tax: money,
      total: money,
      payment_method: z.enum(['cash', 'momo', 'credit']),
      created_at: iso,
    }),
  },
  sale_items: {
    schema: z.object({
      ...base,
      sale_id: id,
      product_id: id.nullish(),
      product_name: name,
      unit_price: money,
      quantity: z.number().int().positive(),
      line_total: money,
    }),
  },
  repayments: {
    schema: z.object({
      ...base,
      customer_id: id,
      user_id: id.nullish(),
      amount: money.positive(),
      method: z.enum(['cash', 'momo']),
      note: z.string().max(500).nullish(),
      created_at: iso,
    }),
  },
};

const DATE_FIELDS = ['created_at', 'updated_at', 'deleted_at'];

// Order matters on push: parents before children.
const PUSH_ORDER = ['merchants', 'users', 'products', 'customers', 'sales', 'sale_items', 'repayments'];

module.exports = { SYNC_TABLES, PUSH_ORDER, DATE_FIELDS };
