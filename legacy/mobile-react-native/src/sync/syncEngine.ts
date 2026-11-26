import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getDb, getMeta, setMeta, transaction } from '../db/database';
import { notifyRemoteChange, onDataChanged } from '../db/events';
import { applyPinReset, getMerchant, getUser, pendingSyncCount } from '../db/repo';
import { hashPin, newRecoveryCode, verifyRecoveryCode } from '../db/pin';
import type { Merchant, SyncTable, User } from '../db/types';
import { isCompleteRecoveryCode, normalizeRecoveryCode } from '../logic/recovery';
import { ApiError, request, setToken, getToken } from './api';
import { translate } from '../i18n';

// FR-13: queued records are pushed to the cloud automatically when internet
// is available, then any changes made on other devices are pulled down.

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'not_linked';

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  pending: number;
  message: string | null;
  /** This shop's phone number belongs to another shop in the cloud; sync is paused until it changes. */
  phoneConflict: boolean;
}

const LOCAL_COLUMNS: Record<SyncTable, string[]> = {
  merchants: ['id', 'shop_name', 'owner_name', 'phone', 'location', 'tax_rate', 'low_stock_threshold', 'currency', 'recovery_hash', 'created_at', 'updated_at'],
  users: ['id', 'name', 'role', 'pin_hash', 'updated_at', 'deleted_at'],
  products: ['id', 'name', 'barcode', 'price', 'stock_qty', 'updated_at', 'deleted_at'],
  customers: ['id', 'name', 'phone', 'credit_ceiling', 'opening_balance', 'updated_at', 'deleted_at'],
  sales: ['id', 'user_id', 'customer_id', 'receipt_no', 'subtotal', 'tax', 'total', 'payment_method', 'created_at', 'updated_at', 'deleted_at'],
  sale_items: ['id', 'sale_id', 'product_id', 'product_name', 'unit_price', 'quantity', 'line_total', 'updated_at', 'deleted_at'],
  repayments: ['id', 'customer_id', 'user_id', 'amount', 'method', 'note', 'created_at', 'updated_at', 'deleted_at'],
};
const TABLES = Object.keys(LOCAL_COLUMNS) as SyncTable[];

let state: SyncState = { status: 'idle', lastSyncedAt: null, pending: 0, message: null, phoneConflict: false };
const listeners = new Set<(s: SyncState) => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSync(fn: (s: SyncState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => {
    listeners.delete(fn);
  };
}

// ───────── Session credentials (kept in memory only, never written to disk) ─────────

let credentials: { userId: string; pin: string } | null = null;

export function setSessionCredentials(userId: string, pin: string) {
  credentials = { userId, pin };
}

export function clearSessionCredentials() {
  credentials = null;
}

interface AuthResponse {
  token: string;
  merchantId: string;
  userId: string;
  role: string;
}

/** Make sure we hold a valid cloud token, registering the shop the first time. */
async function ensureToken(): Promise<boolean> {
  if (await getToken()) return true;
  if (!credentials) return false;

  const merchant = await getMerchant();
  const user = await getUser(credentials.userId);
  if (!merchant || !user) return false;

  const registered = (await getMeta('cloud_registered')) === '1';
  if (!registered && user.role === 'admin') {
    try {
      const res = await request<AuthResponse>('/api/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          merchant: {
            id: merchant.id,
            shop_name: merchant.shop_name,
            owner_name: merchant.owner_name,
            phone: merchant.phone,
            location: merchant.location,
            tax_rate: merchant.tax_rate,
            low_stock_threshold: merchant.low_stock_threshold,
            currency: merchant.currency,
            recovery_hash: merchant.recovery_hash,
            created_at: merchant.created_at,
            updated_at: merchant.updated_at,
          },
          user: { id: user.id, name: user.name },
          pin: credentials.pin,
        },
      });
      await acceptToken(res, merchant.id);
      await clearRecoveryProof(); // the cloud starts with the current PIN and code
      return true;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 409) throw err;
      if (err.code === 'PHONE_TAKEN') {
        await setPhoneConflict(true);
        throw new PhoneTakenError();
      }
      // ALREADY_REGISTERED: an earlier attempt got through. Log in instead
      // (acceptToken below still checks it really is this shop).
    }
  }

  try {
    const res = await request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { phone: merchant.phone, pin: credentials.pin, userId: credentials.userId },
    });
    await acceptToken(res, merchant.id);
    return true;
  } catch (err) {
    if (err instanceof PhoneTakenError) throw err;
    // The PIN was reset offline and the cloud still has the old one: prove the
    // reset with the recovery code that was used, then carry on.
    const proof = await getRecoveryProof();
    if (!(err instanceof ApiError) || err.status !== 401 || !proof || proof.userId !== credentials.userId) throw err;
    const res = await request<AuthResponse>('/api/auth/recover', {
      method: 'POST',
      auth: false,
      body: {
        phone: merchant.phone,
        recoveryCode: proof.code,
        userId: credentials.userId,
        newPin: credentials.pin,
        newRecoveryHash: merchant.recovery_hash,
      },
    });
    await acceptToken(res, merchant.id);
    await clearRecoveryProof();
    return true;
  }
}

// ───────── One phone number = one shop ─────────

export class PhoneTakenError extends Error {
  constructor() {
    super(translate('sync.phoneTaken'));
  }
}

async function setPhoneConflict(on: boolean) {
  await setMeta('phone_conflict', on ? '1' : null);
  setState({ phoneConflict: on });
}

/**
 * Keep a login token only if it belongs to THIS phone's shop. A shop created
 * offline may reuse another shop's number; logging into that shop would mix
 * the two shops' records, so the token is thrown away instead.
 */
async function acceptToken(res: AuthResponse, localMerchantId: string) {
  if (res.merchantId !== localMerchantId) {
    await setToken(null);
    await setPhoneConflict(true);
    throw new PhoneTakenError();
  }
  await setToken(res.token);
  await setMeta('cloud_registered', '1');
  if (state.phoneConflict) await setPhoneConflict(false);
}

// ───────── Forgot PIN (FR-15) ─────────

const PROOF_KEY = 'mpos_recovery_proof';

async function getRecoveryProof(): Promise<{ userId: string; code: string } | null> {
  const raw = await SecureStore.getItemAsync(PROOF_KEY);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function clearRecoveryProof() {
  await SecureStore.deleteItemAsync(PROOF_KEY);
}

export class WrongRecoveryCodeError extends Error {
  constructor() {
    super(translate('forgot.wrongCode'));
  }
}

interface RecoverResponse extends AuthResponse {
  user: User;
}

/**
 * Owner forgot their PIN on a phone that has the shop.
 * Online: the cloud checks the code, so the new PIN works on every phone at once.
 * Offline (or never synced): checked against this phone; the cloud catches up later.
 * Returns the next recovery code, which must be shown to the owner once.
 */
export async function resetOwnerPin(input: { userId: string; code: string; newPin: string }): Promise<{ newCode: string; via: 'cloud' | 'phone' }> {
  const merchant = await getMerchant();
  const user = await getUser(input.userId);
  if (!merchant || !user || user.role !== 'admin') throw new Error(translate('forgot.ownerOnly'));
  if (!isCompleteRecoveryCode(input.code)) throw new WrongRecoveryCodeError();

  const next = await newRecoveryCode();
  const pinHash = await hashPin(input.newPin);
  const net = await NetInfo.fetch();
  const online = !!net.isConnected && net.isInternetReachable !== false;
  const inCloud = (await getMeta('cloud_registered')) === '1';

  if (online && inCloud) {
    try {
      const res = await request<RecoverResponse>('/api/auth/recover', {
        method: 'POST',
        auth: false,
        body: {
          phone: merchant.phone,
          recoveryCode: normalizeRecoveryCode(input.code),
          userId: input.userId,
          newPin: input.newPin,
          newRecoveryHash: next.hash,
        },
      });
      await setToken(res.token);
      await applyPinReset({ userId: input.userId, pinHash, recoveryHash: next.hash, queue: false });
      await clearRecoveryProof();
      setSessionCredentials(input.userId, input.newPin);
      void syncNow();
      return { newCode: next.code, via: 'cloud' };
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) throw new WrongRecoveryCodeError();
      if (!(err instanceof ApiError) || err.status !== 0) throw err;
      // Server unreachable after all: fall back to checking on the phone.
    }
  }

  if (!(await verifyRecoveryCode(input.code, merchant.recovery_hash))) throw new WrongRecoveryCodeError();
  await applyPinReset({ userId: input.userId, pinHash, recoveryHash: next.hash, queue: true });
  if (inCloud) {
    await SecureStore.setItemAsync(PROOF_KEY, JSON.stringify({ userId: input.userId, code: normalizeRecoveryCode(input.code) }));
  }
  await setToken(null); // the old cloud login belongs to the old PIN
  return { newCode: next.code, via: 'phone' };
}

/** "Forgot PIN" on the Restore screen: new phone, shop phone number + recovery code. */
export async function recoverFromCloud(
  phone: string,
  code: string,
  newPin: string,
): Promise<{ merchant: Merchant; user: User; newCode: string }> {
  if (!isCompleteRecoveryCode(code)) throw new WrongRecoveryCodeError();
  const next = await newRecoveryCode();
  let res: RecoverResponse;
  try {
    res = await request<RecoverResponse>('/api/auth/recover', {
      method: 'POST',
      auth: false,
      body: { phone: phone.trim(), recoveryCode: normalizeRecoveryCode(code), newPin, newRecoveryHash: next.hash },
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) throw new WrongRecoveryCodeError();
    throw err;
  }
  await setToken(res.token);
  await setMeta('cloud_registered', '1');
  await setMeta('sync_cursor', '0');
  await pull();
  const merchant = await getMerchant();
  const user = await getUser(res.userId);
  if (!merchant || !user) throw new Error(translate('sync.downloadFailed'));
  setSessionCredentials(user.id, newPin);
  await setMeta('last_synced_at', new Date().toISOString());
  notifyRemoteChange();
  return { merchant, user, newCode: next.code };
}

// ───────── Push ─────────

interface OutboxRow {
  table_name: SyncTable;
  row_id: string;
  queued_at: string;
}

/**
 * Units of a product sold on this phone that the server has not seen yet.
 *
 * Stock rule: the server subtracts each sale line once when it first arrives.
 * So a product row sent up must carry stock *before* those unsent sales, and a
 * product row coming down must have them subtracted again. Without this, a
 * product created or edited and then sold before syncing is counted twice.
 */
async function unsyncedSoldQty(productId: string): Promise<number> {
  const row = await getDb().getFirstAsync<{ qty: number | null }>(
    `SELECT SUM(si.quantity) AS qty FROM sale_items si
     JOIN outbox o ON o.table_name = 'sale_items' AND o.row_id = si.id
     WHERE si.product_id = ? AND si.deleted_at IS NULL`,
    [productId],
  );
  return row?.qty ?? 0;
}

async function push(): Promise<void> {
  const db = getDb();
  for (;;) {
    const queued = await db.getAllAsync<OutboxRow>('SELECT * FROM outbox ORDER BY queued_at LIMIT 500');
    if (queued.length === 0) return;

    const changes: { table: SyncTable; row: Record<string, unknown> }[] = [];
    for (const q of queued) {
      const row = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM ${q.table_name} WHERE id = ?`, [q.row_id]);
      if (!row) continue;
      if (q.table_name === 'products') {
        row.stock_qty = Number(row.stock_qty) + (await unsyncedSoldQty(q.row_id));
      }
      changes.push({ table: q.table_name, row });
    }

    const res = await request<{ accepted: unknown[]; rejected: { table: string; id: string; reason: string }[] }>(
      '/api/sync/push',
      { method: 'POST', body: { changes } },
    );
    if (res.rejected.length) console.warn('[sync] rejected by server', res.rejected);

    // Only clear entries that were not edited again while the request was in flight.
    await transaction(async () => {
      for (const q of queued) {
        await db.runAsync('DELETE FROM outbox WHERE table_name = ? AND row_id = ? AND queued_at = ?', [
          q.table_name,
          q.row_id,
          q.queued_at,
        ]);
      }
    });
    if (queued.length < 500) return;
  }
}

// ───────── Pull ─────────

interface PullResponse {
  changes: Partial<Record<SyncTable, Record<string, unknown>[]>>;
  cursor: number;
  hasMore: boolean;
}

function toSqlValue(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return String(v);
}

async function applyRows(table: SyncTable, rows: Record<string, unknown>[]) {
  const db = getDb();
  const cols = LOCAL_COLUMNS[table];
  const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
  const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
               ON CONFLICT(id) DO UPDATE SET ${updates}`;
  for (const row of rows) {
    // Never overwrite a record that has an unsent local edit.
    const pending = await db.getFirstAsync('SELECT 1 FROM outbox WHERE table_name = ? AND row_id = ?', [table, row.id as string]);
    if (pending) continue;
    if (table === 'products') {
      // The server's count doesn't include sales still waiting on this phone.
      row.stock_qty = Number(row.stock_qty) - (await unsyncedSoldQty(row.id as string));
    }
    await db.runAsync(sql, cols.map((c) => toSqlValue(row[c])));
  }
}

async function pull(): Promise<boolean> {
  const db = getDb();
  let changed = false;
  let cursor = Number((await getMeta('sync_cursor')) || 0);
  for (;;) {
    const res = await request<PullResponse>(`/api/sync/pull?since=${cursor}&limit=500`);
    const tables = TABLES.filter((t) => res.changes[t]?.length);
    if (tables.length) {
      changed = true;
      await transaction(async () => {
        for (const t of tables) await applyRows(t, res.changes[t]!);
      });
    }
    cursor = res.cursor;
    await setMeta('sync_cursor', String(cursor));
    if (!res.hasMore) return changed;
  }
}

// ───────── Orchestration ─────────

let running: Promise<void> | null = null;
/** One follow-up sync that starts as soon as the current one ends. */
let rerun: Promise<void> | null = null;

export async function refreshPending() {
  setState({ pending: await pendingSyncCount() });
}

/**
 * Sync now. The returned promise resolves only after a sync that started
 * *after* this call has finished, so anything saved before calling it has had
 * its chance to upload. If a sync is already running, one follow-up sync is
 * queued (extra calls share it) instead of returning the stale in-flight one.
 */
export function syncNow(): Promise<void> {
  if (running) {
    if (!rerun) {
      rerun = running.then(() => {
        rerun = null;
        return syncNow();
      });
    }
    return rerun;
  }
  running = runOnce().finally(() => {
    running = null;
  });
  return running;
}

async function runOnce(): Promise<void> {
  {
    try {
      const net = await NetInfo.fetch();
      if (!net.isConnected || net.isInternetReachable === false) {
        setState({ status: 'offline', message: translate('sync.offlineMessage') });
        return;
      }
      setState({ status: 'syncing', message: null });

      let tokenOk = false;
      try {
        tokenOk = await ensureToken();
      } catch (err) {
        setState({ status: 'error', message: (err as Error).message });
        return;
      }
      if (!tokenOk) {
        setState({ status: 'not_linked', message: translate('sync.unlockToLink') });
        return;
      }

      try {
        await push();
        // Any offline PIN reset has now reached the cloud; the used code isn't needed any more.
        await clearRecoveryProof();
        const changed = await pull();
        const ts = new Date().toISOString();
        await setMeta('last_synced_at', ts);
        setState({ status: 'idle', lastSyncedAt: ts, message: null });
        if (changed) notifyRemoteChange();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await setToken(null); // expired; a fresh one is fetched next round
        }
        setState({
          status: err instanceof ApiError && err.status === 0 ? 'offline' : 'error',
          message: (err as Error).message,
        });
      }
    } finally {
      await refreshPending();
    }
  }
}

// ───────── Logout support ─────────

export interface BackupStatus {
  /** Records saved on this phone that the cloud doesn't have yet. */
  pending: number;
  /** Whether this shop has ever reached the cloud. If not, logging out loses it. */
  everBackedUp: boolean;
  lastSyncedAt: string | null;
}

export async function backupStatus(): Promise<BackupStatus> {
  return {
    pending: await pendingSyncCount(),
    everBackedUp: (await getMeta('cloud_registered')) === '1',
    lastSyncedAt: await getMeta('last_synced_at'),
  };
}

/**
 * Stops syncing for this phone's shop before it is removed: forgets the PIN and
 * cloud token, then waits for any sync already running so it can't write
 * downloaded rows back into the database after it has been cleared.
 */
export async function endSyncForLogout(): Promise<void> {
  clearSessionCredentials();
  await setToken(null);
  // Let any sync in flight (and a queued follow-up) finish. With no PIN and no
  // token a follow-up stops straight away, so nothing new can be downloaded.
  if (running) await running.catch(() => undefined);
  if (rerun) await rerun.catch(() => undefined);
  await setToken(null);
  setState({ status: 'not_linked', pending: 0, lastSyncedAt: null, message: null, phoneConflict: false });
}

let started = false;

/** Wire up automatic syncing. Safe to call more than once. */
export async function startSyncEngine() {
  if (started) return;
  started = true;
  setState({ lastSyncedAt: await getMeta('last_synced_at'), phoneConflict: (await getMeta('phone_conflict')) === '1' });
  await refreshPending();

  let debounce: ReturnType<typeof setTimeout> | null = null;
  onDataChanged((source) => {
    if (source !== 'local') return;
    void refreshPending();
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => void syncNow(), 1500);
  });

  let wasConnected = false;
  NetInfo.addEventListener((net) => {
    const connected = !!net.isConnected && net.isInternetReachable !== false;
    if (connected && !wasConnected) void syncNow();
    if (!connected) setState({ status: 'offline', message: translate('sync.offlineMessage') });
    wasConnected = connected;
  });

  AppState.addEventListener('change', (s) => {
    if (s === 'active') void syncNow();
  });

  const timer = setInterval(() => void syncNow(), 2 * 60 * 1000);
  // In Node (tests) don't let this timer keep the process alive. No-op on phones.
  (timer as unknown as { unref?: () => void }).unref?.();
}

// ───────── Restore a shop onto a new phone ─────────

export async function restoreFromCloud(phone: string, pin: string): Promise<{ merchant: Merchant; user: User }> {
  const res = await request<AuthResponse & { user: User }>('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { phone: phone.trim(), pin },
  });
  await setToken(res.token);
  await setMeta('cloud_registered', '1');
  await setMeta('sync_cursor', '0');
  await pull();
  const merchant = await getMerchant();
  const user = await getUser(res.userId);
  if (!merchant || !user) throw new Error(translate('sync.downloadFailed'));
  setSessionCredentials(user.id, pin);
  await setMeta('last_synced_at', new Date().toISOString());
  notifyRemoteChange();
  return { merchant, user };
}

/**
 * While registering: is this number free in the cloud?
 * Returns null when it can't be checked (offline); sync will catch a clash later.
 */
export async function checkPhoneAvailable(phone: string): Promise<boolean | null> {
  try {
    const net = await NetInfo.fetch();
    if (!net.isConnected || net.isInternetReachable === false) return null;
    const res = await request<{ available: boolean }>('/api/auth/phone-check', {
      method: 'POST',
      auth: false,
      body: { phone: phone.trim() },
    });
    return res.available;
  } catch {
    return null;
  }
}
