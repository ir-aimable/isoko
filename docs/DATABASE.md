# Isoko POS database design

The cloud database (PostgreSQL, [server/db/migrations/001_schema.sql](../server/db/migrations/001_schema.sql)) and the phone database (SQLite, [mobile/lib/data/database.dart](../mobile/lib/data/database.dart)) have the same tables and the same derived views. The phone holds one shop, so its tables have no `shop_id` column.

## Entity–relationship diagram

```mermaid
erDiagram
    SHOPS ||--o{ USERS : employs
    SHOPS ||--o{ PRODUCTS : sells
    SHOPS ||--o{ CUSTOMERS : "gives credit to"
    SHOPS ||--|| SYNC_COUNTERS : "revision counter"
    PRODUCTS ||--o{ STOCK_ADJUSTMENTS : "stock moves"
    USERS ||--o{ STOCK_ADJUSTMENTS : records
    USERS ||--o{ SALES : makes
    CUSTOMERS |o--o{ SALES : "buys on credit"
    SALES ||--|{ SALE_ITEMS : contains
    PRODUCTS ||--o{ SALE_ITEMS : "sold as"
    CUSTOMERS ||--o{ REPAYMENTS : pays
    USERS ||--o{ REPAYMENTS : receives

    SHOPS {
        uuid id PK
        varchar shop_name
        varchar phone UK "E.164, the shop's login"
        varchar location
        int tax_rate_bp "basis points, 1800 = 18%"
        int low_stock_threshold
        char currency
        text recovery_hash "bcrypt"
    }
    USERS {
        uuid id PK
        uuid shop_id FK
        varchar full_name
        varchar role "admin | attendant"
        bool is_owner "one per shop"
        text pin_hash "bcrypt"
        timestamptz pin_changed_at
        timestamptz deleted_at
    }
    PRODUCTS {
        uuid id PK
        uuid shop_id FK
        varchar name
        varchar barcode
        bigint unit_price "RWF"
        timestamptz deleted_at
    }
    STOCK_ADJUSTMENTS {
        uuid id PK
        uuid product_id FK
        uuid user_id FK
        int quantity "+ received, - damaged"
        varchar reason "opening | restock | correction | damaged"
    }
    CUSTOMERS {
        uuid id PK
        uuid shop_id FK
        varchar full_name
        varchar phone
        bigint credit_limit
        bigint opening_balance "debt from the paper ledger"
        timestamptz deleted_at
    }
    SALES {
        uuid id PK
        uuid shop_id FK
        uuid user_id FK
        uuid customer_id FK "required when credit"
        varchar receipt_no UK
        varchar payment_method "cash | momo | credit"
        int tax_rate_bp "rate on the day"
        timestamptz voided_at
    }
    SALE_ITEMS {
        uuid sale_id PK, FK
        smallint line_no PK
        uuid product_id FK
        int quantity
        bigint unit_price "price on the day"
    }
    REPAYMENTS {
        uuid id PK
        uuid customer_id FK
        uuid user_id FK
        bigint amount
        varchar method "cash | momo"
        timestamptz voided_at
    }
```

Every synchronised table also has `created_at`, `updated_at` and `rev` (left out above for space).

## Why it is in third normal form

| Rule | How the schema meets it |
|---|---|
| **1NF**: atomic values, no repeating groups | A sale's lines are rows in `sale_items`, not a list inside `sales`. Every column holds one value. |
| **2NF**: no partial dependency on part of a composite key | The only composite key is `sale_items (sale_id, line_no)`. `product_id`, `quantity` and `unit_price` describe that one line, so they depend on the whole key. |
| **3NF**: no transitive dependency (non-key → non-key) | Nothing that can be calculated from other columns is stored. The derived values live in views. The product name is not copied into `sale_items`: it is reached through `product_id`. |

**Derived values (views, never stored):**

| View | Formula |
|---|---|
| `sale_totals` | subtotal = Σ(quantity × unit_price); tax = ⌊(subtotal × tax_rate_bp + 5000) / 10000⌋; total = subtotal + tax |
| `customer_balances` | opening_balance + Σ credit sale totals − Σ repayments (cancelled ones excluded) |
| `product_stock` | Σ stock adjustments − Σ units sold (cancelled sales excluded) |

**Stored on purpose (history, not duplication):** `sale_items.unit_price` and `sales.tax_rate_bp` record the price and tax rate *on the day of the sale*. They are facts about that sale; later price or tax changes must not rewrite old receipts.

Deriving the balance and the stock also solves a synchronisation problem. Two phones selling offline only ever *add* rows (sales, repayments, stock adjustments), so they can never overwrite each other's balance or stock figure.

## Integrity rules enforced by the database

| Rule | Mechanism |
|---|---|
| **A credit sale may not take a customer over their limit** | Deferred constraint triggers `sales_credit_limit` / `sale_items_credit_limit` run `enforce_credit_limit()`, which locks the customer row (`FOR UPDATE`) and raises `CREDIT_LIMIT_EXCEEDED` if the new balance exceeds `credit_limit`. The lock makes two simultaneous sales to the same customer wait for each other. |
| Credit sales name a customer | `CHECK (payment_method <> 'credit' OR customer_id IS NOT NULL)` |
| Records cannot point into another shop | `check_same_shop()` / `check_item_same_shop()` triggers |
| One phone number per shop | `UNIQUE (phone)` |
| Exactly one owner per shop, always an admin, never removed | partial unique index + `CHECK` constraints |
| Sale lines and stock adjustments are history | `forbid_change()` triggers reject `UPDATE` |
| Money and quantities are sane | `CHECK (unit_price > 0)`, `CHECK (quantity > 0)`, `CHECK (credit_limit >= 0)` … |
| PINs are never stored in clear | `CHECK (pin_hash ~ bcrypt pattern)` |
| Sync revisions commit in order | `stamp_rev()` trigger takes the next number from the shop's `sync_counters` row, whose row lock orders concurrent writers |

## Where the credit limit is checked

1. **Checkout screen**: the new balance is shown live. Over the limit, the screen turns red and the *Complete sale* button is disabled.
2. **Phone database transaction** (`Repository.createSale`): the balance is recalculated inside the transaction that saves the sale, so data that changed since the screen was drawn (e.g. a sale synced from another phone) is taken into account.
3. **PostgreSQL** (`enforce_credit_limit`): when the sale reaches the cloud. This catches the one case the phone cannot see: two phones selling on credit to the same customer while both are offline. The second sale is refused, the phone shows it under *Settings → Sync issues*, and the owner records how it was actually paid (cash / MoMo) or cancels it.

Tests: `server/test/api.test.js` (group *credit limit (objective 3)*), `mobile/test/repository_test.dart`, `mobile/test/app_ui_test.dart` and `mobile/test/sync_e2e_test.dart`.
