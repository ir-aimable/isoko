// Test doubles for native-only modules. The app's own code runs unchanged.
// SQLite is a real SQLite engine (Node's built-in node:sqlite), so every SQL
// statement in src/db is executed for real.

/* eslint-disable @typescript-eslint/no-require-imports */

jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');

  const norm = (params: unknown[] = []) =>
    params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
  const plain = (row: Record<string, unknown> | undefined) => (row ? { ...row } : null);

  class FakeDatabase {
    private db: InstanceType<typeof DatabaseSync>;
    private inTx = false;
    constructor() {
      this.db = new DatabaseSync(':memory:');
    }
    async execAsync(sql: string) {
      this.db.exec(sql);
    }
    async runAsync(sql: string, params?: unknown[]) {
      const r = this.db.prepare(sql).run(...norm(params));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    }
    async getAllAsync(sql: string, params?: unknown[]) {
      return this.db.prepare(sql).all(...norm(params)).map(plain);
    }
    async getFirstAsync(sql: string, params?: unknown[]) {
      return plain(this.db.prepare(sql).get(...norm(params)));
    }
    // Same semantics as expo-sqlite: plain BEGIN/COMMIT, not exclusive.
    async withTransactionAsync(task: () => Promise<void>) {
      if (this.inTx) throw new Error('cannot start a transaction within a transaction');
      this.inTx = true;
      this.db.exec('BEGIN');
      try {
        await task();
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      } finally {
        this.inTx = false;
      }
    }
  }
  return { openDatabaseAsync: async () => new FakeDatabase() };
});

jest.mock('expo-crypto', () => {
  const nodeCrypto = require('node:crypto');
  return {
    randomUUID: () => nodeCrypto.randomUUID(),
    getRandomBytes: (n: number) => new Uint8Array(nodeCrypto.randomBytes(n)),
  };
});

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: async (k: string) => store.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void store.set(k, v),
    deleteItemAsync: async (k: string) => void store.delete(k),
  };
});

jest.mock('@react-native-community/netinfo', () => {
  const state = () => {
    const online = (globalThis as { __ONLINE__?: boolean }).__ONLINE__ !== false;
    return { isConnected: online, isInternetReachable: online };
  };
  return {
    __esModule: true,
    default: { fetch: async () => state(), addEventListener: () => () => undefined },
  };
});

jest.mock('expo-haptics', () => ({
  selectionAsync: async () => undefined,
  impactAsync: async () => undefined,
  notificationAsync: async () => undefined,
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

jest.mock('expo-print', () => ({
  printAsync: jest.fn(async () => undefined),
  printToFileAsync: jest.fn(async () => ({ uri: 'file:///tmp/receipt.pdf' })),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-camera', () => ({
  CameraView: () => null,
  useCameraPermissions: () => [{ granted: true }, async () => ({ granted: true })],
}));

// Official mock: provides fixed screen insets so SafeAreaProvider renders.
jest.mock('react-native-safe-area-context', () => {
  const mock = require('react-native-safe-area-context/jest/mock');
  return mock.default ?? mock;
});

// The test phone is set to English.
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en', languageTag: 'en-RW' }],
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => undefined),
}));

// Fonts: treat as loaded so the app renders immediately.
jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
  isLoaded: () => true,
  loadAsync: async () => undefined,
}));

// Icons render as plain placeholders.
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const Icon = ({ name }: { name: string }) => React.createElement(Text, null, `[${name}]`);
  return { Ionicons: Icon };
});

// bcrypt is slow on purpose; the tests use the real algorithm at low cost.
jest.setTimeout(60000);
