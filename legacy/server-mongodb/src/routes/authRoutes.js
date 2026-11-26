const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { col, nextRev, toApi, withTransaction } = require('../db');
const { signToken } = require('../auth');
const { normalizePhone, phoneVariants } = require('../phone');
const config = require('../config');

const router = express.Router();

// Slow down PIN guessing: a 4-digit PIN only has 10,000 combinations.
const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

const pinSchema = z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits');
// Any common spelling is accepted and turned into +2507… (see phone.js).
const phoneSchema = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (!phone) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid phone number' });
    return z.NEVER;
  }
  return phone;
});
/** Matches a shop saved under the new or an older spelling of the number. */
const byPhone = (phone) => ({ phone: { $in: phoneVariants(phone) } });
const bcryptHash = z.string().regex(/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/, 'must be a bcrypt hash');

const registerSchema = z.object({
  merchant: z.object({
    id: z.string().uuid(),
    shop_name: z.string().trim().min(2).max(120),
    owner_name: z.string().trim().min(2).max(120),
    phone: phoneSchema,
    location: z.string().trim().max(160).nullish(),
    tax_rate: z.number().min(0).max(100).default(0),
    low_stock_threshold: z.number().int().min(0).default(5),
    currency: z.string().default('RWF'),
    recovery_hash: bcryptHash.nullish(),
    created_at: z.string().datetime().optional(),
    updated_at: z.string().datetime().optional(),
  }),
  user: z.object({
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(120),
  }),
  pin: pinSchema,
});

const DUPLICATE_KEY = 11000;
const PHONE_TAKEN_MESSAGE = 'This phone number is already used by another shop. Each shop needs its own number.';

// Lets the app check a number while registering, before creating the shop.
// (Registering with a taken number reveals the same, so this leaks nothing new.)
const phoneCheckLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many checks. Try again later.' },
});

router.post('/phone-check', phoneCheckLimiter, async (req, res, next) => {
  const parsed = z.object({ phone: phoneSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'A valid phone number is required' });
  try {
    const taken = await col('merchants').findOne(byPhone(parsed.data.phone), { projection: { _id: 1 } });
    return res.json({ available: !taken });
  } catch (err) {
    return next(err);
  }
});

// FR-01: register a shop account protected by a 4-digit PIN.
router.post('/register', pinLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid registration data', details: parsed.error.flatten() });
  }
  const { merchant: m, user, pin } = parsed.data;

  try {
    const exists = await col('merchants').findOne({ $or: [byPhone(m.phone), { _id: m.id }] }, { projection: { _id: 1 } });
    if (exists) {
      // Tell the phone whether this is its own shop (an earlier attempt got through,
      // so log in) or somebody else's shop (never log in: pick another number).
      return exists._id === m.id
        ? res.status(409).json({ code: 'ALREADY_REGISTERED', error: 'This shop is already registered. Log in instead.' })
        : res.status(409).json({ code: 'PHONE_TAKEN', error: PHONE_TAKEN_MESSAGE });
    }

    const pinHash = await bcrypt.hash(pin, 10);
    const now = new Date();

    await withTransaction(async (session) => {
      await col('merchants').insertOne(
        {
          _id: m.id,
          shop_name: m.shop_name,
          owner_name: m.owner_name,
          phone: m.phone,
          location: m.location ?? null,
          tax_rate: m.tax_rate,
          low_stock_threshold: m.low_stock_threshold,
          currency: m.currency,
          recovery_hash: m.recovery_hash ?? null,
          created_at: m.created_at ? new Date(m.created_at) : now,
          updated_at: m.updated_at ? new Date(m.updated_at) : now,
          rev: await nextRev(m.id, session),
        },
        { session },
      );
      await col('users').insertOne(
        {
          _id: user.id,
          merchant_id: m.id,
          name: user.name,
          role: 'admin',
          pin_hash: pinHash,
          updated_at: now,
          deleted_at: null,
          rev: await nextRev(m.id, session),
        },
        { session },
      );
    });

    const token = signToken({ merchantId: m.id, userId: user.id, role: 'admin' });
    return res.status(201).json({ token, merchantId: m.id, userId: user.id, role: 'admin' });
  } catch (err) {
    if (err.code === DUPLICATE_KEY) {
      // Lost a race with another registration using the same number.
      return res.status(409).json({ code: 'PHONE_TAKEN', error: PHONE_TAKEN_MESSAGE });
    }
    return next(err);
  }
});

const loginSchema = z.object({
  phone: phoneSchema,
  pin: pinSchema,
  userId: z.string().uuid().optional(),
});

// FR-02: authenticate by PIN. Also used to restore a shop onto a new phone.
router.post('/login', pinLimiter, async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Phone and 4-digit PIN are required' });
  }
  const { phone, pin, userId } = parsed.data;

  try {
    const m = await col('merchants').findOne(byPhone(phone));
    if (!m) {
      return res.status(401).json({ error: 'Wrong phone number or PIN' });
    }
    const filter = { merchant_id: m._id, deleted_at: null };
    if (userId) filter._id = userId;
    // 'admin' sorts before 'attendant', so the owner's PIN is tried first.
    const users = await col('users').find(filter).sort({ role: 1 }).toArray();

    for (const u of users) {
      // eslint-disable-next-line no-await-in-loop
      if (await bcrypt.compare(pin, u.pin_hash)) {
        const token = signToken({ merchantId: m._id, userId: u._id, role: u.role });
        return res.json({
          token,
          merchantId: m._id,
          userId: u._id,
          role: u.role,
          user: { id: u._id, name: u.name, role: u.role },
          merchant: toApi(m),
        });
      }
    }
    return res.status(401).json({ error: 'Wrong phone number or PIN' });
  } catch (err) {
    return next(err);
  }
});

// FR-15: owner forgot the PIN. Stricter limit: a recovery code is the last line of defence.
const recoverLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Math.max(5, Math.floor(config.authRateLimit / 2)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many recovery attempts. Try again in an hour.' },
});

const recoverSchema = z.object({
  phone: phoneSchema,
  recoveryCode: z.string().regex(/^[A-Z0-9]{12}$/),
  newPin: pinSchema,
  newRecoveryHash: bcryptHash,
  userId: z.string().uuid().optional(),
});

class CodeAlreadyUsed extends Error {}

router.post('/recover', recoverLimiter, async (req, res, next) => {
  const parsed = recoverSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Phone, recovery code and a 4-digit PIN are required' });
  }
  const { phone, recoveryCode, newPin, newRecoveryHash, userId } = parsed.data;
  // Same answer whether the phone, the code or the owner is wrong.
  const fail = () => res.status(401).json({ error: 'Wrong phone number or recovery code' });

  try {
    const m = await col('merchants').findOne(byPhone(phone));
    if (!m || !m.recovery_hash) return fail();
    if (!(await bcrypt.compare(recoveryCode, m.recovery_hash))) return fail();

    const filter = { merchant_id: m._id, role: 'admin', deleted_at: null };
    if (userId) filter._id = userId;
    // Lowest rev = the admin created first, i.e. the shop owner.
    const admin = await col('users').find(filter).sort({ rev: 1 }).limit(1).next();
    if (!admin) return fail();

    const pinHash = await bcrypt.hash(newPin, 10);
    const now = new Date();
    await withTransaction(async (session) => {
      // One-time use: only succeeds if the code hasn't been replaced meanwhile.
      const used = await col('merchants').updateOne(
        { _id: m._id, recovery_hash: m.recovery_hash },
        { $set: { recovery_hash: newRecoveryHash, updated_at: now, rev: await nextRev(m._id, session) } },
        { session },
      );
      if (used.matchedCount === 0) throw new CodeAlreadyUsed();
      await col('users').updateOne(
        { _id: admin._id },
        // pin_changed_at makes logins issued with the old PIN invalid (see auth.js).
        { $set: { pin_hash: pinHash, pin_changed_at: now, updated_at: now, rev: await nextRev(m._id, session) } },
        { session },
      );
    });

    const token = signToken({ merchantId: m._id, userId: admin._id, role: 'admin' });
    const merchant = await col('merchants').findOne({ _id: m._id });
    return res.json({
      token,
      merchantId: m._id,
      userId: admin._id,
      role: 'admin',
      user: { id: admin._id, name: admin.name, role: 'admin' },
      merchant: toApi(merchant),
    });
  } catch (err) {
    if (err instanceof CodeAlreadyUsed) return fail();
    return next(err);
  }
});

module.exports = router;
