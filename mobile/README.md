# Isoko POS – Flutter app

See the [project README](../README.md) for setup, features and tests.

```
lib/
  main.dart, app.dart     start-up, providers, root (onboarding / lock / app)
  data/                   SQLite schema (3NF + views), repository, PIN hashing
  sync/                   API client and offline-first sync engine
  state/                  session (PIN lock) and cart
  logic/                  money, credit rule, phone numbers, receipts, dates
  screens/                UI
  i18n/ + assets/i18n/    English, Français, Ikinyarwanda, Kiswahili
```
