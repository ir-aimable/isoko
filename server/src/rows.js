// Database row -> API shape (what the phone stores). Dates become ISO strings.

const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

function shopRow(r) {
  return {
    id: r.id,
    shop_name: r.shop_name,
    phone: r.phone,
    location: r.location,
    tax_rate_bp: r.tax_rate_bp,
    low_stock_threshold: r.low_stock_threshold,
    currency: r.currency.trim(),
    recovery_hash: r.recovery_hash,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
    rev: r.rev,
  };
}

function userRow(r) {
  return {
    id: r.id,
    full_name: r.full_name,
    role: r.role,
    is_owner: r.is_owner,
    pin_hash: r.pin_hash,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
    deleted_at: iso(r.deleted_at),
    rev: r.rev,
  };
}

/** Any other synced row: drop shop_id, stringify dates. */
function genericRow(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (k === 'shop_id' || k === 'pin_changed_at') continue;
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

const toApi = { shops: shopRow, users: userRow };
const rowFor = (table, r) => (toApi[table] ?? genericRow)(r);

module.exports = { shopRow, userRow, genericRow, rowFor };
