const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { query, withTransaction } = require('../db');
const { signToken } = require('../auth');
const { normalizePhone } = require('../phone');
const config = require('../config');
const { shopRow, userRow } = require('../rows');

const router = express.Router();

// A 4-digit PIN has only 10,000 combinations: slow down guessing.
const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', error: 'Too many attempts. Try again in 15 minutes.' },
});
const recoverLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Math.max(5, Math.floor(config.authRateLimit / 2)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', error: 'Too many recovery attempts. Try again in an hour.' },
});

const pin = z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits');
const phone = z.string().transform((value, ctx) => {
  const p = normalizePhone(value);
  if (!p) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid phone number' });
    return z.NEVER;
  }
  return p;
});
const bcryptHash = z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/);
const iso = z.string().datetime({ offset: true });

const PHONE_TAKEN = { code: 'PHONE_TAKEN', error: 'This phone number is already used by another shop.' };

async function session(shopId, userId) {
  const [shop, user] = await Promise.all([
    query('SELECT * FROM shops WHERE id = $1', [shopId]),
    query('SELECT * FROM users WHERE id = $1', [userId]),
  ]);
  const u = user.rows[0];
  return {
    token: signToken({ shopId, userId, role: u.role, pinChangedAt: u.pin_changed_at }),
    shop: shopRow(shop.rows[0]),
    user: userRow(u),
  };
}

// Lets the app check a number while the owner is still typing it.
router.post('/phone-check', pinLimiter, async (req, res, next) => {
  const parsed = z.object({ phone }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', error: 'A valid phone number is required' });
  try {
    const { rowCount } = await query('SELECT 1 FROM shops WHERE phone = $1', [parsed.data.phone]);
    return res.json({ available: rowCount === 0 });
  } catch (err) {
    return next(err);
  }
});

const registerSchema = z.object({
  shop: z.object({
    id: z.string().uuid(),
    shop_name: z.string().trim().min(2).max(120),
    phone,
    location: z.string().trim().max(160).nullish(),
    tax_rate_bp: z.number().int().min(0).max(10000).default(0),
    low_stock_threshold: z.number().int().min(0).default(5),
    currency: z.string().length(3).default('RWF'),
    recovery_hash: bcryptHash.nullish(),
    created_at: iso.optional(),
  }),
  owner: z.object({
    id: z.string().uuid(),
    full_name: z.string().trim().min(2).max(120),
    created_at: iso.optional(),
  }),
  pin,
});

// Register a shop and its owner. The phone usually created both offline first,
// so the IDs come from the phone.
router.post('/register', pinLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'VALIDATION', error: 'Invalid registration data', details: parsed.error.flatten() });
  }
  const { shop: s, owner, pin: ownerPin } = parsed.data;
  try {
    const existing = await query('SELECT id FROM shops WHERE id = $1 OR phone = $2', [s.id, s.phone]);
    if (existing.rows.length) {
      // Its own shop (an earlier attempt got through): log in instead. Someone else's: pick another number.
      return existing.rows.some((r) => r.id === s.id)
        ? res.status(409).json({ code: 'ALREADY_REGISTERED', error: 'This shop is already registered. Log in instead.' })
        : res.status(409).json(PHONE_TAKEN);
    }
    const pinHash = await bcrypt.hash(ownerPin, 10);
    await withTransaction(async (c) => {
      await c.query(
        `INSERT INTO shops (id, shop_name, phone, location, tax_rate_bp, low_stock_threshold, currency, recovery_hash, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9, now()),now())`,
        [s.id, s.shop_name, s.phone, s.location || null, s.tax_rate_bp, s.low_stock_threshold, s.currency,
          s.recovery_hash ?? null, s.created_at ?? null],
      );
      await c.query('UPDATE shops SET updated_at = updated_at WHERE id = $1', [s.id]); // stamp a sync revision
      await c.query(
        `INSERT INTO users (id, shop_id, full_name, role, is_owner, pin_hash, created_at, updated_at)
         VALUES ($1,$2,$3,'admin',TRUE,$4,COALESCE($5, now()),now())`,
        [owner.id, s.id, owner.full_name, pinHash, owner.created_at ?? null],
      );
    });
    return res.status(201).json(await session(s.id, owner.id));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json(PHONE_TAKEN); // lost a race for the number
    return next(err);
  }
});

const loginSchema = z.object({ phone, pin, userId: z.string().uuid().optional() });

// Log in with the shop phone and a PIN. Also restores a shop onto a new phone.
router.post('/login', pinLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', error: 'Phone and 4-digit PIN are required' });
  const { phone: p, pin: given, userId } = parsed.data;
  try {
    const shop = (await query('SELECT id FROM shops WHERE phone = $1', [p])).rows[0];
    if (shop) {
      const { rows: users } = await query(
        `SELECT id, pin_hash FROM users WHERE shop_id = $1 AND deleted_at IS NULL AND ($2::uuid IS NULL OR id = $2)
         ORDER BY is_owner DESC, role, created_at`,
        [shop.id, userId ?? null],
      );
      for (const u of users) {
        // eslint-disable-next-line no-await-in-loop
        if (await bcrypt.compare(given, u.pin_hash)) return res.json(await session(shop.id, u.id));
      }
    }
    return res.status(401).json({ code: 'WRONG_CREDENTIALS', error: 'Wrong phone number or PIN' });
  } catch (err) {
    return next(err);
  }
});

const recoverSchema = z.object({
  phone,
  recoveryCode: z.string().regex(/^[A-Z0-9]{12}$/),
  newPin: pin,
  newRecoveryHash: bcryptHash,
});

// The owner forgot the PIN: a one-time recovery code sets a new one.
router.post('/recover', recoverLimiter, async (req, res, next) => {
  const parsed = recoverSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', error: 'Phone, recovery code and a 4-digit PIN are required' });
  const { phone: p, recoveryCode, newPin, newRecoveryHash } = parsed.data;
  const fail = () => res.status(401).json({ code: 'WRONG_RECOVERY', error: 'Wrong phone number or recovery code' });
  try {
    const shop = (await query('SELECT id, recovery_hash FROM shops WHERE phone = $1', [p])).rows[0];
    if (!shop?.recovery_hash || !(await bcrypt.compare(recoveryCode, shop.recovery_hash))) return fail();
    const pinHash = await bcrypt.hash(newPin, 10);
    const ownerId = await withTransaction(async (c) => {
      // One-time use: only succeeds if nobody used the code in the meantime.
      const used = await c.query(
        'UPDATE shops SET recovery_hash = $1, updated_at = now() WHERE id = $2 AND recovery_hash = $3',
        [newRecoveryHash, shop.id, shop.recovery_hash],
      );
      if (used.rowCount === 0) return null;
      const { rows } = await c.query(
        `UPDATE users SET pin_hash = $1, pin_changed_at = now(), updated_at = now()
         WHERE shop_id = $2 AND is_owner RETURNING id`,
        [pinHash, shop.id],
      );
      return rows[0]?.id ?? null;
    });
    if (!ownerId) return fail();
    return res.json(await session(shop.id, ownerId));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
