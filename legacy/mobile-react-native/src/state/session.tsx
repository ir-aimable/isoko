import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { initDatabase, resetDatabase } from '../db/database';
import { onDataChanged } from '../db/events';
import { getMerchant, getUser, listUsers } from '../db/repo';
import { verifyPin } from '../db/pin';
import type { Merchant, User } from '../db/types';
import { translate, type TKey } from '../i18n';
import {
  clearSessionCredentials,
  endSyncForLogout,
  setSessionCredentials,
  startSyncEngine,
  syncNow,
} from '../sync/syncEngine';

type Phase = 'loading' | 'onboarding' | 'locked' | 'unlocked';

interface SessionValue {
  phase: Phase;
  /** What start-up is doing right now (translation key, shown on the loader). */
  bootStatus: TKey;
  /** Set if start-up failed; the loader offers a retry. */
  bootError: string | null;
  retryBoot: () => void;
  merchant: Merchant | null;
  user: User | null;
  isAdmin: boolean;
  unlock: (userId: string, pin: string) => Promise<boolean>;
  startSession: (user: User, pin: string) => Promise<void>;
  lock: () => void;
  /**
   * Removes the shop from this phone and returns to the Welcome screen.
   * Needs an owner (admin) PIN. Cloud data is untouched.
   */
  logout: (ownerPin: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  refresh: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);
const AUTO_LOCK_MS = 5 * 60 * 1000;

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const backgroundedAt = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const m = await getMerchant();
    setMerchant(m);
    setUser((current) => current);
    if (!m) setPhase('onboarding');
    return undefined;
  }, []);

  const [bootStatus, setBootStatus] = useState<TKey>('loader.starting');
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setBootError(null);
        setBootStatus('loader.openingRecords');
        await initDatabase();
        setBootStatus('loader.loadingShop');
        const m = await getMerchant();
        if (cancelled) return;
        setMerchant(m);
        setPhase(m ? 'locked' : 'onboarding');
        setBootStatus('loader.ready');
        // Sync starts in the background; it never blocks opening the app.
        void startSyncEngine();
      } catch (err) {
        if (!cancelled) setBootError((err as Error).message || 'Unknown error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

  const retryBoot = useCallback(() => setBootAttempt((n) => n + 1), []);

  // Keep shop settings fresh when they change locally or arrive from the cloud.
  useEffect(
    () =>
      onDataChanged(async () => {
        const m = await getMerchant();
        if (m) setMerchant(m);
        setUser((u) => u);
        if (user) {
          const fresh = await getUser(user.id);
          if (fresh && !fresh.deleted_at) setUser(fresh);
        }
      }),
    [user],
  );

  const startSession = useCallback(async (u: User, pin: string) => {
    setSessionCredentials(u.id, pin);
    setUser(u);
    setMerchant(await getMerchant());
    setPhase('unlocked');
    void syncNow();
  }, []);

  // FR-02: authenticate by PIN before granting access.
  const unlock = useCallback(
    async (userId: string, pin: string) => {
      const u = await getUser(userId);
      if (!u || u.deleted_at) return false;
      if (!(await verifyPin(pin, u.pin_hash))) return false;
      await startSession(u, pin);
      return true;
    },
    [startSession],
  );

  const lock = useCallback(() => {
    clearSessionCredentials();
    setUser(null);
    setPhase('locked');
  }, []);

  const logout = useCallback(async (ownerPin: string) => {
    const admins = (await listUsers()).filter((u) => u.role === 'admin');
    let approved = false;
    for (const a of admins) {
      if (await verifyPin(ownerPin, a.pin_hash)) {
        approved = true;
        break;
      }
    }
    if (!approved) return { ok: false as const, reason: translate('logout.wrongPin') };

    await endSyncForLogout();
    await resetDatabase();
    setUser(null);
    setMerchant(null);
    setPhase('onboarding');
    return { ok: true as const };
  }, []);

  // Lock the till automatically if the phone was away for a while.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') backgroundedAt.current = Date.now();
      if (s === 'active' && backgroundedAt.current && Date.now() - backgroundedAt.current > AUTO_LOCK_MS) {
        lock();
      }
      if (s === 'active') backgroundedAt.current = null;
    });
    return () => sub.remove();
  }, [lock]);

  const value = useMemo<SessionValue>(
    () => ({
      phase,
      bootStatus,
      bootError,
      retryBoot,
      merchant,
      user,
      isAdmin: user?.role === 'admin',
      unlock,
      startSession,
      lock,
      logout,
      refresh,
    }),
    [phase, bootStatus, bootError, retryBoot, merchant, user, unlock, startSession, lock, logout, refresh],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
