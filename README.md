# Isoko POS: Mobile Point of Sale & Credit Management

An offline-first sales and credit book for small traders at Kigali City Market. It replaces the paper ledger: totals are calculated automatically, every customer has a credit limit that **cannot be exceeded**, records are backed up to the cloud, and the owner can see daily sales, debts and fast-selling items.

| Part | Stack |
|---|---|
| Mobile app ([mobile/](mobile/)) | **Flutter** (Dart 3), Material 3, Provider |
| Phone database | **SQLite** (`sqflite`): works fully offline |
| Cloud service ([server/](server/)) | **Node.js** + Express REST API |
| Cloud database | **PostgreSQL**, normalised to **3NF** ([docs/DATABASE.md](docs/DATABASE.md)) |
| Security | 4-digit PINs stored as bcrypt hashes, JWT bearer tokens, role-based access, HTTPS in production |

The previous React Native + MongoDB version is kept in [legacy/](legacy/) for reference and can be deleted.

## How the objectives are met

| Objective | Where |
|---|---|
| **1. 3NF database + mobile UI that enforces credit limits on low-cost phones** | [server/db/migrations/001_schema.sql](server/db/migrations/001_schema.sql) and [mobile/lib/data/database.dart](mobile/lib/data/database.dart). Balances, stock and totals are views, never stored. The design is explained in [docs/DATABASE.md](docs/DATABASE.md). |
| **2. Offline-first Flutter app with Node.js + PostgreSQL sync** | Every write goes to SQLite and an outbox in one transaction. [mobile/lib/sync/sync_engine.dart](mobile/lib/sync/sync_engine.dart) pushes and pulls with the API ([server/src/routes/syncRoutes.js](server/src/routes/syncRoutes.js)) |
| **3. Stability, data integrity, user acceptance; every over-limit credit sale blocked** | The credit rule is checked three times: on the checkout screen (red, button disabled), inside the phone's save transaction, and by a PostgreSQL constraint trigger. Tests below. |

## Features

- **Register a shop** with a 4-digit PIN (weak PINs refused) and get a one-time **recovery code** for a forgotten PIN.
- **PIN lock**: 5 wrong tries lock entry for 30 s; auto-lock after 5 min in the background.
- **Products**: add, edit, delete, barcode scanning, stock received / damaged, low-stock warnings.
- **Selling**: cart with automatic subtotal, tax and total; pay by **cash** (with change), **Mobile Money** or **credit**.
- **Credit customers**: limit per customer, opening debt carried over from the paper ledger, balance bar, call / SMS reminder, full credit history.
- **Repayments** (cash / MoMo) reduce the balance at once.
- **Receipts**: share as text (WhatsApp/SMS), as PDF, or print. Admins can cancel (void) a sale: its goods return to stock and a credit sale leaves the balance.
- **Reports**: daily and monthly totals by payment method, sales per day, top products, repayments, debtors list (shareable PDF).
- **Staff**: owner/admin vs. sales attendant. Attendants only sell and take repayments, enforced in the app **and** by the server.
- **Four languages**: English, Français, Ikinyarwanda, Kiswahili (the Kinyarwanda and Kiswahili texts should be reviewed by a native speaker).
- **Sync issues** screen: if two phones sold on credit to the same customer while both offline and together passed the limit, the cloud refuses the second sale and the owner records how it was really paid, or cancels it.

## Quick start

### 1. Cloud service

Needs Node.js 20+. With no PostgreSQL installed, an embedded one is downloaded automatically:

```bash
cd server
npm install
npm run dev:embedded          # API + PostgreSQL on http://localhost:4000, docs at /api/docs
```

With your own PostgreSQL:

```bash
cp .env.example .env          # set DATABASE_URL and JWT_SECRET
npm start                     # applies migrations, then listens on :4000
```

### 2. Mobile app

Needs the Flutter SDK (3.38+) and, to run on Android, the Android SDK (Android Studio).

```bash
cd mobile
flutter pub get
flutter run                                                # emulator reaches the server at http://10.0.2.2:4000
flutter run --dart-define=API_URL=http://192.168.1.20:4000 # a real phone on the same Wi-Fi
flutter build apk --release --dart-define=API_URL=https://<your-api>.onrender.com
```

The server address can also be changed in the app (Restore screen → Server settings, or Settings → Server).

### 3. Deploy

[render.yaml](render.yaml) is a Render Blueprint that creates the API and a managed PostgreSQL database (Render → New → Blueprint). Use the resulting `https://` URL as `API_URL` for release builds.

## Tests

```bash
cd server && npm test        # 31 tests on a real PostgreSQL (embedded, started automatically)
cd mobile && flutter test    # logic, i18n, SQLite repository and a full UI walkthrough

# Two phones against the real server (offline credit sales to one customer):
cd server && PORT=4100 npm run dev:embedded -- --fresh
cd mobile && E2E_API_URL=http://localhost:4100 flutter test test/sync_e2e_test.dart
```

What they cover:

- **Credit rule**: a sale exactly at the limit passes and one franc over is blocked. Tax and opening balance count towards the limit, and so do repayments and voids. Over-limit sales are refused by the phone's database transaction, by the API, and by PostgreSQL even when written directly in SQL. Two simultaneous sales to one customer: only one passes.
- **Integrity**: derived stock and balances, idempotent pushes, last-write-wins, cross-shop isolation, protected owner account, one phone number per shop, revision-ordered pull with paging.
- **Security**: wrong PIN / unknown phone give the same answer, one-time recovery codes, old logins cancelled by a PIN change or staff removal, attendant restrictions.
- **UI walkthrough** (offline): register → recovery code → product → customer → over-limit credit sale blocked → sale at the limit → receipt → repayment → lock/unlock.
- **i18n**: all four languages have every key and placeholder; every key used in the code exists.
- **Phone numbers**: the server and the app share one set of cases ([shared/phone_cases.json](shared/phone_cases.json)).

## Sync design (short)

- IDs are UUIDs made on the phone, so records created offline keep their identity.
- Each local write and its outbox entry are saved in one transaction. Sync pushes the outbox, then pulls everything after a per-shop **revision cursor** that PostgreSQL stamps in commit order, so phone clock errors cannot cause missed records.
- Edits (products, customers, staff, shop) use last-write-wins on `updated_at`. Sales, repayments and stock adjustments are append-only history, so they never conflict. Deletes are soft.
- A record the cloud refuses never blocks the queue. If it was an edit, the cloud's copy comes back and the phone reverts. If it was a sale, it appears under **Settings → Sync issues**.

## API

Swagger UI at `/api/docs`, OpenAPI spec at `/api/openapi.json` (a test fails if a route is missing from it).

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/phone-check` | public (rate limited) |
| POST | `/api/auth/register` | public (rate limited) |
| POST | `/api/auth/login` | public (rate limited) |
| POST | `/api/auth/recover` | public (5 per hour) |
| POST | `/api/sync/push` | signed in |
| GET | `/api/sync/pull?since=<rev>` | signed in |
| GET | `/api/reports/summary?from&to` | admin |
| GET | `/api/reports/debtors` | admin |
| GET | `/api/reports/low-stock` | admin |
| GET | `/api/health` | public |

## Known limitations

- Staff PIN hashes are copied to every phone of the shop so any of them can unlock offline. A 4-digit PIN hash can be brute-forced by someone who extracts it from a rooted phone.
- Barcode uniqueness is checked on the phone, not in the cloud (two phones could give one barcode to two products while offline).
- A shop that is backed up needs internet to reset a forgotten owner PIN.
