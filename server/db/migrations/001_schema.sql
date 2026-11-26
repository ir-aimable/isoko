-- Isoko POS: cloud database schema (PostgreSQL 14+)
--
-- Normalised to third normal form (3NF):
--   * every non-key column depends on the key, the whole key and nothing but the key;
--   * nothing that can be calculated is stored. A customer's debt, a product's
--     stock level and a sale's total are DERIVED in the views at the bottom of
--     this file. Two phones selling offline therefore never overwrite each
--     other's balances: they only ever add rows.
--
-- Facts that are history, not duplicates, ARE stored:
--   * sale_items.unit_price  - the price charged on that day (prices change);
--   * sales.tax_rate_bp      - the tax rate in force on that day.
--
-- Money is BIGINT in whole Rwandan francs (RWF has no minor unit in daily use),
-- so there is no floating-point rounding anywhere. Tax rates are basis points
-- (1800 = 18.00 %).
--
-- Identity: every primary key is a UUID generated on the phone, so a record
-- created offline keeps the same identity after it reaches the cloud.
--
-- Sync: every synchronised table has a `rev` column. A trigger stamps it from a
-- per-shop counter in the same transaction as the write; the counter's row lock
-- makes revisions commit in order, so phones can safely pull "rev > cursor".

-- ───────────────────────────── Shops & people ─────────────────────────────

CREATE TABLE shops (
  id                  UUID PRIMARY KEY,
  shop_name           VARCHAR(120) NOT NULL CHECK (length(btrim(shop_name)) >= 2),
  phone               VARCHAR(16)  NOT NULL UNIQUE CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  location            VARCHAR(160),
  tax_rate_bp         INTEGER      NOT NULL DEFAULT 0 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
  low_stock_threshold INTEGER      NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  currency            CHAR(3)      NOT NULL DEFAULT 'RWF',
  recovery_hash       TEXT,                       -- bcrypt hash of the owner's recovery code
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  rev                 BIGINT       NOT NULL DEFAULT 0
);

CREATE TABLE sync_counters (
  shop_id  UUID PRIMARY KEY REFERENCES shops (id) ON DELETE CASCADE,
  last_rev BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE users (
  id             UUID PRIMARY KEY,
  shop_id        UUID         NOT NULL REFERENCES shops (id),
  full_name      VARCHAR(120) NOT NULL CHECK (length(btrim(full_name)) >= 2),
  role           VARCHAR(10)  NOT NULL CHECK (role IN ('admin', 'attendant')),
  is_owner       BOOLEAN      NOT NULL DEFAULT FALSE,
  pin_hash       TEXT         NOT NULL CHECK (pin_hash ~ '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'),
  pin_changed_at TIMESTAMPTZ,                     -- logins issued before this are refused
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  rev            BIGINT       NOT NULL DEFAULT 0,
  CONSTRAINT owner_is_admin CHECK (NOT is_owner OR role = 'admin'),
  CONSTRAINT owner_not_deleted CHECK (NOT is_owner OR deleted_at IS NULL)
);
CREATE UNIQUE INDEX users_one_owner_per_shop ON users (shop_id) WHERE is_owner;
CREATE INDEX users_shop_rev ON users (shop_id, rev);

-- ───────────────────────────── Goods ─────────────────────────────

CREATE TABLE products (
  id         UUID PRIMARY KEY,
  shop_id    UUID         NOT NULL REFERENCES shops (id),
  name       VARCHAR(120) NOT NULL CHECK (length(btrim(name)) >= 1),
  barcode    VARCHAR(64),
  unit_price BIGINT       NOT NULL CHECK (unit_price > 0),
  created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  rev        BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX products_shop_rev ON products (shop_id, rev);
CREATE INDEX products_shop_barcode ON products (shop_id, barcode) WHERE barcode IS NOT NULL;

-- Stock is never stored. It is the sum of these movements minus what was sold.
CREATE TABLE stock_adjustments (
  id         UUID PRIMARY KEY,
  shop_id    UUID        NOT NULL REFERENCES shops (id),
  product_id UUID        NOT NULL REFERENCES products (id),
  user_id    UUID        NOT NULL REFERENCES users (id),
  quantity   INTEGER     NOT NULL CHECK (quantity <> 0),
  reason     VARCHAR(12) NOT NULL CHECK (reason IN ('opening', 'restock', 'correction', 'damaged')),
  created_at TIMESTAMPTZ NOT NULL,
  rev        BIGINT      NOT NULL DEFAULT 0
);
CREATE INDEX stock_adjustments_shop_rev ON stock_adjustments (shop_id, rev);
CREATE INDEX stock_adjustments_product ON stock_adjustments (product_id);

-- ───────────────────────────── Credit customers ─────────────────────────────

CREATE TABLE customers (
  id              UUID PRIMARY KEY,
  shop_id         UUID         NOT NULL REFERENCES shops (id),
  full_name       VARCHAR(120) NOT NULL CHECK (length(btrim(full_name)) >= 1),
  phone           VARCHAR(20),
  credit_limit    BIGINT       NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  opening_balance BIGINT       NOT NULL DEFAULT 0 CHECK (opening_balance >= 0), -- debt carried over from the paper ledger
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,
  rev             BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX customers_shop_rev ON customers (shop_id, rev);

-- ───────────────────────────── Sales ─────────────────────────────

CREATE TABLE sales (
  id             UUID PRIMARY KEY,
  shop_id        UUID        NOT NULL REFERENCES shops (id),
  user_id        UUID        NOT NULL REFERENCES users (id),
  customer_id    UUID        REFERENCES customers (id),
  receipt_no     VARCHAR(20) NOT NULL,
  payment_method VARCHAR(6)  NOT NULL CHECK (payment_method IN ('cash', 'momo', 'credit')),
  tax_rate_bp    INTEGER     NOT NULL DEFAULT 0 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
  created_at     TIMESTAMPTZ NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL,
  voided_at      TIMESTAMPTZ,
  rev            BIGINT      NOT NULL DEFAULT 0,
  CONSTRAINT credit_needs_customer CHECK (payment_method <> 'credit' OR customer_id IS NOT NULL),
  CONSTRAINT receipt_unique UNIQUE (shop_id, receipt_no)
);
CREATE INDEX sales_shop_rev ON sales (shop_id, rev);
CREATE INDEX sales_shop_created ON sales (shop_id, created_at);
CREATE INDEX sales_customer ON sales (customer_id) WHERE customer_id IS NOT NULL;

CREATE TABLE sale_items (
  sale_id    UUID     NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
  line_no    SMALLINT NOT NULL CHECK (line_no > 0),
  product_id UUID     NOT NULL REFERENCES products (id),
  quantity   INTEGER  NOT NULL CHECK (quantity > 0),
  unit_price BIGINT   NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (sale_id, line_no)
);
CREATE INDEX sale_items_product ON sale_items (product_id);

CREATE TABLE repayments (
  id          UUID PRIMARY KEY,
  shop_id     UUID         NOT NULL REFERENCES shops (id),
  customer_id UUID         NOT NULL REFERENCES customers (id),
  user_id     UUID         NOT NULL REFERENCES users (id),
  amount      BIGINT       NOT NULL CHECK (amount > 0),
  method      VARCHAR(6)   NOT NULL CHECK (method IN ('cash', 'momo')),
  note        VARCHAR(200),
  created_at  TIMESTAMPTZ  NOT NULL,
  updated_at  TIMESTAMPTZ  NOT NULL,
  voided_at   TIMESTAMPTZ,
  rev         BIGINT       NOT NULL DEFAULT 0
);
CREATE INDEX repayments_shop_rev ON repayments (shop_id, rev);
CREATE INDEX repayments_customer ON repayments (customer_id);

-- ───────────────────────────── Derived values (views) ─────────────────────────────

-- Tax is rounded half-up to a whole franc with integer arithmetic. The phone
-- uses exactly the same formula (mobile/lib/logic/money.dart).
CREATE VIEW sale_totals AS
SELECT s.id AS sale_id,
       s.shop_id,
       s.customer_id,
       s.payment_method,
       s.created_at,
       s.voided_at,
       t.subtotal,
       (t.subtotal * s.tax_rate_bp + 5000) / 10000                AS tax,
       t.subtotal + (t.subtotal * s.tax_rate_bp + 5000) / 10000   AS total
FROM sales s
CROSS JOIN LATERAL (
  SELECT COALESCE(SUM(i.unit_price * i.quantity), 0)::BIGINT AS subtotal
  FROM sale_items i WHERE i.sale_id = s.id
) t;

CREATE VIEW customer_balances AS
SELECT c.id AS customer_id,
       c.shop_id,
       c.credit_limit,
       c.opening_balance
         + COALESCE((SELECT SUM(st.total) FROM sale_totals st
                     WHERE st.customer_id = c.id AND st.payment_method = 'credit' AND st.voided_at IS NULL), 0)
         - COALESCE((SELECT SUM(r.amount) FROM repayments r
                     WHERE r.customer_id = c.id AND r.voided_at IS NULL), 0) AS balance
FROM customers c;

CREATE VIEW product_stock AS
SELECT p.id AS product_id,
       p.shop_id,
       COALESCE((SELECT SUM(a.quantity) FROM stock_adjustments a WHERE a.product_id = p.id), 0)
         - COALESCE((SELECT SUM(i.quantity) FROM sale_items i JOIN sales s ON s.id = i.sale_id
                     WHERE i.product_id = p.id AND s.voided_at IS NULL), 0) AS stock_qty
FROM products p;

-- ───────────────────────────── Sync revision stamping ─────────────────────────────

CREATE FUNCTION stamp_rev() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sid UUID := CASE WHEN TG_TABLE_NAME = 'shops' THEN NEW.id ELSE NEW.shop_id END;
BEGIN
  INSERT INTO sync_counters (shop_id, last_rev) VALUES (sid, 1)
  ON CONFLICT (shop_id) DO UPDATE SET last_rev = sync_counters.last_rev + 1
  RETURNING last_rev INTO NEW.rev;
  RETURN NEW;
END $$;

-- shops: AFTER-insert counter row needs the shop to exist first, so stamp shops
-- with a separate BEFORE UPDATE trigger and give new shops rev 0 (they are sent
-- to the phone by /auth/register and /auth/login directly).
CREATE FUNCTION stamp_shop_rev() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE sync_counters SET last_rev = last_rev + 1 WHERE shop_id = NEW.id RETURNING last_rev INTO NEW.rev;
  RETURN NEW;
END $$;
CREATE FUNCTION create_shop_counter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sync_counters (shop_id, last_rev) VALUES (NEW.id, 0);
  RETURN NULL;
END $$;
CREATE TRIGGER shops_counter AFTER INSERT ON shops FOR EACH ROW EXECUTE FUNCTION create_shop_counter();
CREATE TRIGGER shops_rev BEFORE UPDATE ON shops FOR EACH ROW EXECUTE FUNCTION stamp_shop_rev();

CREATE TRIGGER users_rev             BEFORE INSERT OR UPDATE ON users             FOR EACH ROW EXECUTE FUNCTION stamp_rev();
CREATE TRIGGER products_rev          BEFORE INSERT OR UPDATE ON products          FOR EACH ROW EXECUTE FUNCTION stamp_rev();
CREATE TRIGGER stock_adjustments_rev BEFORE INSERT OR UPDATE ON stock_adjustments FOR EACH ROW EXECUTE FUNCTION stamp_rev();
CREATE TRIGGER customers_rev         BEFORE INSERT OR UPDATE ON customers         FOR EACH ROW EXECUTE FUNCTION stamp_rev();
CREATE TRIGGER sales_rev             BEFORE INSERT OR UPDATE ON sales             FOR EACH ROW EXECUTE FUNCTION stamp_rev();
CREATE TRIGGER repayments_rev        BEFORE INSERT OR UPDATE ON repayments        FOR EACH ROW EXECUTE FUNCTION stamp_rev();

-- ───────────────────────────── Integrity rules ─────────────────────────────

-- Every row must belong to the same shop as the rows it points at.
CREATE FUNCTION check_same_shop() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bad BOOLEAN := FALSE;
BEGIN
  -- (PL/pgSQL does not short-circuit AND, so fields are only read inside the matching branch.)
  bad := EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.user_id AND u.shop_id <> NEW.shop_id);
  IF TG_TABLE_NAME IN ('sales', 'repayments') THEN
    bad := bad OR EXISTS (SELECT 1 FROM customers c WHERE c.id = NEW.customer_id AND c.shop_id <> NEW.shop_id);
  ELSE
    bad := bad OR EXISTS (SELECT 1 FROM products p WHERE p.id = NEW.product_id AND p.shop_id <> NEW.shop_id);
  END IF;
  IF bad THEN
    RAISE EXCEPTION 'CROSS_SHOP_REFERENCE' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sales_same_shop             BEFORE INSERT OR UPDATE ON sales             FOR EACH ROW EXECUTE FUNCTION check_same_shop();
CREATE TRIGGER repayments_same_shop        BEFORE INSERT OR UPDATE ON repayments        FOR EACH ROW EXECUTE FUNCTION check_same_shop();
CREATE TRIGGER stock_adjustments_same_shop BEFORE INSERT OR UPDATE ON stock_adjustments FOR EACH ROW EXECUTE FUNCTION check_same_shop();

CREATE FUNCTION check_item_same_shop() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM sales s JOIN products p ON p.id = NEW.product_id
             WHERE s.id = NEW.sale_id AND p.shop_id <> s.shop_id) THEN
    RAISE EXCEPTION 'CROSS_SHOP_REFERENCE' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sale_items_same_shop BEFORE INSERT OR UPDATE ON sale_items FOR EACH ROW EXECUTE FUNCTION check_item_same_shop();

-- THE CREDIT RULE (objective 3): a credit sale that would take the customer's
-- balance above their credit limit is refused by the database itself, whatever
-- client sent it. The trigger is DEFERRED so it runs once the sale's lines are
-- in place, and it locks the customer row so two simultaneous sales to the
-- same customer are checked one after the other, never side by side.
CREATE FUNCTION enforce_credit_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  s       sales%ROWTYPE;
  lim     BIGINT;
  bal     BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'sales' THEN
    SELECT * INTO s FROM sales WHERE id = NEW.id;
  ELSE
    SELECT * INTO s FROM sales WHERE id = NEW.sale_id;
  END IF;
  IF NOT FOUND OR s.payment_method <> 'credit' OR s.voided_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- An edit that does not make the sale newly count against the customer is not re-checked
  -- (e.g. a limit lowered later must not make old sales impossible to sync).
  IF TG_TABLE_NAME = 'sales' AND TG_OP = 'UPDATE' THEN
    IF OLD.payment_method = 'credit' AND OLD.voided_at IS NULL
       AND OLD.customer_id IS NOT DISTINCT FROM NEW.customer_id THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT credit_limit INTO lim FROM customers WHERE id = s.customer_id FOR UPDATE;
  SELECT balance INTO bal FROM customer_balances WHERE customer_id = s.customer_id;
  IF bal > lim THEN
    RAISE EXCEPTION 'CREDIT_LIMIT_EXCEEDED'
      USING ERRCODE = 'P0001',
            DETAIL = format('customer=%s balance=%s limit=%s', s.customer_id, bal, lim);
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER sales_credit_limit
  AFTER INSERT OR UPDATE OF payment_method, customer_id, voided_at ON sales
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_credit_limit();

CREATE CONSTRAINT TRIGGER sale_items_credit_limit
  AFTER INSERT ON sale_items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_credit_limit();

-- Sale lines are history: once written they are never changed.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: % rows cannot be changed', TG_TABLE_NAME USING ERRCODE = 'P0003';
END $$;
CREATE TRIGGER sale_items_immutable        BEFORE UPDATE ON sale_items        FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER stock_adjustments_immutable BEFORE UPDATE ON stock_adjustments FOR EACH ROW EXECUTE FUNCTION forbid_change();
