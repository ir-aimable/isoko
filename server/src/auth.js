const jwt = require('jsonwebtoken');
const config = require('./config');
const { query } = require('./db');

/**
 * pv ("PIN version") is the moment the user's PIN last changed. When the PIN
 * changes again, every token carrying the old value stops working.
 */
const pinVersion = (pinChangedAt) => (pinChangedAt ? pinChangedAt.getTime() : 0);

function signToken({ shopId, userId, role, pinChangedAt }) {
  return jwt.sign({ sid: shopId, role, pv: pinVersion(pinChangedAt) }, config.jwtSecret, {
    subject: userId,
    expiresIn: config.jwtExpiresIn,
  });
}

async function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ code: 'NO_TOKEN', error: 'Missing bearer token' });

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return res.status(401).json({ code: 'BAD_TOKEN', error: 'Invalid or expired token' });
  }

  try {
    // The token alone is not enough: the account must still exist, and a PIN
    // change cancels every login issued before it.
    const { rows } = await query(
      'SELECT role, deleted_at, pin_changed_at FROM users WHERE id = $1 AND shop_id = $2',
      [payload.sub, payload.sid],
    );
    const user = rows[0];
    if (!user || user.deleted_at) return res.status(401).json({ code: 'USER_REMOVED', error: 'This account has been removed' });
    if (payload.pv !== pinVersion(user.pin_changed_at)) {
      return res.status(401).json({ code: 'PIN_CHANGED', error: 'The PIN was changed. Log in again.' });
    }
    // The current role, so a change by the owner applies straight away.
    req.auth = { shopId: payload.sid, userId: payload.sub, role: user.role };
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAdmin(req, res, next) {
  if (req.auth?.role !== 'admin') return res.status(403).json({ code: 'ADMIN_ONLY', error: 'Merchant admin access required' });
  return next();
}

module.exports = { signToken, requireAuth, requireAdmin };
