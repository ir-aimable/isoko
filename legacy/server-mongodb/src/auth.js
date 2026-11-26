const jwt = require('jsonwebtoken');
const config = require('./config');
const { col } = require('./db');

function signToken({ merchantId, userId, role }) {
  return jwt.sign({ mid: merchantId, role }, config.jwtSecret, {
    subject: userId,
    expiresIn: config.jwtExpiresIn,
  });
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  try {
    // The token alone isn't enough: the account must still exist, and a PIN
    // reset (FR-15) cancels every login issued before it.
    const user = await col('users').findOne(
      { _id: payload.sub, merchant_id: payload.mid },
      { projection: { role: 1, deleted_at: 1, pin_changed_at: 1 } },
    );
    if (!user || user.deleted_at) {
      return res.status(401).json({ error: 'This account has been removed' });
    }
    if (user.pin_changed_at && Math.floor(user.pin_changed_at.getTime() / 1000) > payload.iat) {
      return res.status(401).json({ error: 'The PIN was reset. Log in again.' });
    }
    // Use the current role, so a change by the owner applies straight away.
    req.auth = { merchantId: payload.mid, userId: payload.sub, role: user.role };
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAdmin(req, res, next) {
  if (req.auth?.role !== 'admin') {
    return res.status(403).json({ error: 'Merchant admin access required' });
  }
  return next();
}

module.exports = { signToken, requireAuth, requireAdmin };
