# Isoko POS – Mobile Point of Sale & Credit Management

Mobile POS and credit book for traders in Kigali City Market. Replaces the paper ledger notebook.

| Part | Stack |
|---|---|
| Mobile app (`mobile/`) | React Native (Expo SDK 58) + TypeScript |
| Local database | SQLite (`expo-sqlite`), offline-first |
| Backend (`server/`) | Node.js + Express REST API |
| Cloud database | MongoDB Atlas (official `mongodb` driver) |
| Security | 4-digit PIN stored as bcrypt hash, JWT bearer tokens, HTTPS in production |

## Quick start

### 1. Backend

```bash
cd server
cp .env.example .env        # set DATABASE_URL (Atlas connection string) and JWT_SECRET
npm install
npm start                   # creates collections and indexes on first run, listens on :4000
```

In Atlas, allow your server's IP under **Network Access**. The database name is taken from the connection string (the part after `.mongodb.net/`). Give this app its own database (e.g. `/mpos`); don't share one with another app.

If startup fails with `querySrv ECONNREFUSED` (common on Windows), add `DNS_SERVERS=8.8.8.8,1.1.1.1` to `.env`.

### 2. Mobile app

```bash
cd mobile
cp .env.example .env        # point EXPO_PUBLIC_API_URL at the server
npm install
npx expo start              # press "a" for Android
```

The barcode scanner needs a real camera: use a physical phone with a development build (`npx expo run:android`) or Expo Go.

### Tests

```bash
cd server
npm test
```

By default the tests start a temporary in-memory MongoDB (`mongodb-memory-server`, downloads `mongod` once). If that download is blocked, point them at an **empty** throwaway database instead. They refuse to run on a database with data, and drop it when done:

```bash
TEST_DATABASE_URL="mongodb+srv://<user>:<password>@<cluster>.mongodb.net/mpos_test" npm test
```

### Mobile tests

```bash
cd mobile
npm run typecheck
npm test                                        # logic, local SQLite, UI walkthrough
E2E_API_URL=http://localhost:4100 npm test      # + two-phone sync against a running API
```

The UI walkthrough renders the real app offline: register, PIN lock, products, customers, a credit sale blocked over the limit, a completed sale and receipt, a repayment, reports, and attendant restrictions. Local database tests run the app's SQL on a real SQLite engine. Run the sync tests against a server backed by a **throwaway** database.

### Building the APK

```bash
cd mobile
npx eas-cli login
npx eas-cli build -p android --profile preview  # installable APK, API = Render URL from eas.json
```

## Requirement coverage

| SRS | Where |
|---|---|
| FR-01 Register shop with 4-digit PIN | `RegisterShopScreen`, `POST /api/auth/register` |
| FR-02 PIN login | `LockScreen` (5 tries, then 30 s lockout; auto-lock after 5 min in background) |
| FR-03 Product add/edit/delete/view | `ProductsScreen`, `ProductFormScreen` |
| FR-04 Barcode scanning | `ScannerScreen` (expo-camera) – in Sell and in product form |
| FR-05 Cart with subtotal, tax, total | `state/cart.tsx`, `logic/cart.ts`, `CheckoutScreen` |
| FR-06 Cash / Mobile Money / Credit | `CheckoutScreen` |
| FR-07 Credit customers + limit | `CustomerFormScreen` |
| FR-08 Block sale over limit | `logic/credit.ts` `approveCreditSale()`, checked live and again on save |
| FR-09 Repayments update balance | `RepaymentScreen` |
| FR-10 Digital receipt, share/print | `ReceiptScreen` – WhatsApp/SMS text, PDF, print |
| FR-11 Reduce stock, low-stock warning | `repo.createSale()`, warning on receipt + Home |
| FR-12 Works offline | All data in SQLite first |
| FR-13 Auto sync | `sync/syncEngine.ts` – on reconnect, after each change, every 2 min |
| FR-14 Daily/monthly reports, debtors | `ReportsScreen`, `GET /api/reports/*` |
| FR-15 Forgot PIN *(added)* | Owner: one-time recovery code (`ForgotPinScreen`, Restore → "Forgot PIN?", `POST /api/auth/recover`). Attendants: owner resets in Settings → Staff |

## Languages

The app is in **English, Français, Ikinyarwanda and Kiswahili**. The language is chosen on the Welcome page (and can be changed in Settings → Language). It is remembered on the phone, survives logout, and on first launch follows the phone's language when it is one of the four.

- Texts live in `mobile/src/i18n/en.ts`, `fr.ts`, `rw.ts`, `sw.ts`. Screens use `t('key')`; other code uses `translate('key')`.
- TypeScript rejects an unknown key, and `test/i18n.test.ts` fails if a language is missing a key or a `{{value}}` slot.
- Receipts and SMS reminders are produced in the current language. Server error messages are mapped to the chosen language for the common cases.
- The Kinyarwanda and Kiswahili texts should be reviewed by a native speaker before release.

## Roles

- **Merchant Admin** – everything.
- **Sales Attendant** – sales and repayments only. Product edit, customer edit, credit limits, settings, staff and reports are hidden in the app **and** rejected by the server.

## Sync design

- IDs are UUIDs generated on the phone, so offline records keep their identity.
- Every local write goes into an `outbox` table. Sync pushes the outbox, then pulls server changes.
- Each document's `_id` is the phone-generated UUID.
- The server stamps each document with a per-shop `rev` counter, incremented in the same transaction as the write, so revisions commit in order. Phones pull "everything after my cursor". Phone clock errors cannot cause missed records.
- MongoDB does not enforce field types, so every pushed row is validated (zod) first. A bad row is rejected alone and does not block the rest of the queue.
- Edits use last-write-wins on `updated_at`. Deletes are soft (`deleted_at`) so they reach other phones.
- **Customer debt is never stored.** It is `opening_balance + credit sales − repayments`, so two phones selling to the same customer offline cannot overwrite each other's balance.
- Stock: the server reduces stock when a new sale line arrives, then pushes the new level to other phones. A product row sent up carries its stock *before* the phone's unsynced sales (and a row coming down has them subtracted), so each sale is counted exactly once.
- Local database transactions are queued so a background sync and a sale at the till can't collide.

## API

Interactive documentation (Swagger UI): **https://mpos-api-vm3y.onrender.com/api/docs**, or `http://localhost:4000/api/docs` when running locally. The raw OpenAPI 3 spec is at `/api/openapi.json` (import it into Postman). To try protected endpoints, call `POST /api/auth/login`, then click **Authorize** and paste the `token`.

The spec lives in `server/src/openapi.js`. `server/test/docs.test.js` fails if a route is added or removed without updating it.

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/register` | public (rate limited) |
| POST | `/api/auth/login` | public (rate limited) |
| POST | `/api/auth/recover` | public (5 per hour): recovery code → new owner PIN |
| POST | `/api/sync/push` | any signed-in user |
| GET | `/api/sync/pull?since=<rev>` | any signed-in user |
| GET | `/api/reports/sales?period=daily\|monthly` | admin |
| GET | `/api/reports/debtors` | admin |
| GET | `/api/health` | public |
| GET | `/api/docs` | public: Swagger UI |
| GET | `/api/openapi.json` | public: OpenAPI 3 spec |
