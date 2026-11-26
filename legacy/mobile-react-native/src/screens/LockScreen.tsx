import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { PinDots, PinPad } from '../components/PinPad';
import { listUsers } from '../db/repo';
import type { User } from '../db/types';
import { useI18n } from '../i18n';
import { useSession } from '../state/session';
import type { RootScreen } from '../navigation/types';
import { colors, radius, spacing } from '../theme';

const MAX_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

// FR-02: PIN login before access is granted.
export default function LockScreen({ navigation }: RootScreen<'Lock'>) {
  const { merchant, unlock } = useSession();
  const { t } = useI18n();
  const [users, setUsers] = useState<User[]>([]);
  const [selected, setSelected] = useState<User | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(0);
  const [showOwnerHint, setShowOwnerHint] = useState(false);
  const attempts = useRef(0);

  useEffect(() => {
    void listUsers().then((list) => {
      setUsers(list);
      setSelected(list[0] ?? null);
    });
  }, []);

  useEffect(() => {
    if (lockedFor <= 0) return undefined;
    const timer = setTimeout(() => setLockedFor((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [lockedFor]);

  const tryUnlock = async (value: string) => {
    if (!selected) return;
    setBusy(true);
    const ok = await unlock(selected.id, value);
    if (ok) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    attempts.current += 1;
    setBusy(false);
    if (attempts.current >= MAX_ATTEMPTS) {
      attempts.current = 0;
      setLockedFor(LOCKOUT_SECONDS);
      setError(t('lock.tooMany'));
    } else {
      setError(t('lock.wrongPin', { count: MAX_ATTEMPTS - attempts.current }));
    }
    setTimeout(() => setPin(''), 350);
  };

  const onDigit = (d: string) => {
    if (busy || lockedFor > 0) return;
    setError(null);
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length === 4) void tryUnlock(next);
  };

  const prompt =
    lockedFor > 0
      ? t('lock.tryAgainIn', { s: lockedFor })
      : selected
        ? t('lock.enterPinFor', { name: selected.name.split(' ')[0] })
        : t('lock.enterPin');

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.top}>
        <View style={styles.logo}>
          <Ionicons name="storefront" size={30} color={colors.white} />
        </View>
        <Text style={styles.shop} numberOfLines={1}>
          {merchant?.shop_name ?? t('app.name')}
        </Text>
        {merchant?.location ? <Text style={styles.sub}>{merchant.location}</Text> : null}
      </View>

      {users.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.users}>
          {users.map((u) => {
            const active = selected?.id === u.id;
            return (
              <Pressable
                key={u.id}
                onPress={() => {
                  setSelected(u);
                  setPin('');
                  setError(null);
                  setShowOwnerHint(false);
                }}
                style={[styles.userChip, active && styles.userChipActive]}
              >
                <Ionicons name={u.role === 'admin' ? 'shield-checkmark' : 'person'} size={16} color={active ? colors.primary : colors.white} />
                <Text style={[styles.userName, active && { color: colors.primary }]}>{u.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={{ alignItems: 'center' }}>
        <Text style={styles.prompt}>{prompt}</Text>
        <PinDots length={4} filled={pin.length} error={!!error} dark />
        <Text style={styles.error}>{error ?? ' '}</Text>
        <Pressable
          onPress={() => {
            if (!selected) return;
            if (selected.role === 'admin') {
              setShowOwnerHint(false);
              navigation.navigate('ForgotPin', { userId: selected.id });
            } else {
              setShowOwnerHint(true);
            }
          }}
          hitSlop={10}
          accessibilityRole="button"
          style={styles.forgot}
        >
          <Text style={styles.forgotText}>{t('lock.forgot')}</Text>
        </Pressable>
        {showOwnerHint ? <Text style={styles.hint}>{t('lock.askOwner')}</Text> : null}
      </View>

      <View style={{ paddingBottom: spacing.xl }}>
        <PinPad onDigit={onDigit} onDelete={() => setPin((p) => p.slice(0, -1))} disabled={busy || lockedFor > 0} dark />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primaryDark, justifyContent: 'space-between' },
  top: { alignItems: 'center', paddingTop: spacing.xxl, paddingHorizontal: spacing.xl },
  logo: { width: 64, height: 64, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  shop: { color: colors.white, fontSize: 24, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.7)', fontSize: 14, marginTop: 4 },
  users: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  userChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  userChipActive: { backgroundColor: colors.white },
  userName: { color: colors.white, fontWeight: '700' },
  prompt: { color: colors.white, fontSize: 17, fontWeight: '600' },
  error: { color: '#FFB4B4', fontWeight: '600', minHeight: 20 },
  forgot: { marginTop: spacing.sm, paddingVertical: 4, paddingHorizontal: spacing.md },
  forgotText: { color: colors.white, fontWeight: '700', textDecorationLine: 'underline' },
  hint: { color: 'rgba(255,255,255,0.85)', textAlign: 'center', marginTop: spacing.xs, paddingHorizontal: spacing.xl },
});
