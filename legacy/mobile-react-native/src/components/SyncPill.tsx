import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { Text } from './Text';
import { Ionicons } from '@expo/vector-icons';
import { useI18n } from '../i18n';
import { useSyncState } from '../state/hooks';
import { syncNow } from '../sync/syncEngine';
import { colors, radius } from '../theme';

export function SyncPill({ dark }: { dark?: boolean }) {
  const s = useSyncState();
  const { t } = useI18n();
  const meta = {
    idle: s.pending > 0
      ? { icon: 'cloud-upload-outline' as const, label: t('sync.toSync', { count: s.pending }), color: colors.warning }
      : { icon: 'cloud-done-outline' as const, label: t('sync.synced'), color: colors.success },
    syncing: { icon: 'sync' as const, label: t('sync.syncing'), color: colors.info },
    offline: { icon: 'cloud-offline-outline' as const, label: s.pending ? t('sync.offlineSaved', { count: s.pending }) : t('sync.offline'), color: colors.muted },
    error: { icon: 'warning-outline' as const, label: t('sync.issue'), color: colors.danger },
    not_linked: { icon: 'cloud-outline' as const, label: t('sync.notLinked'), color: colors.muted },
  }[s.status];

  return (
    <Pressable
      onPress={() => void syncNow()}
      accessibilityRole="button"
      accessibilityLabel={t('sync.a11y', { label: meta.label })}
      style={[styles.pill, { backgroundColor: dark ? 'rgba(255,255,255,0.14)' : colors.surface }]}
    >
      {s.status === 'syncing' ? (
        <ActivityIndicator size="small" color={dark ? colors.white : meta.color} />
      ) : (
        <Ionicons name={meta.icon} size={16} color={dark ? colors.white : meta.color} />
      )}
      <Text style={[styles.text, { color: dark ? colors.white : colors.inkSoft }]}>{meta.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: radius.pill },
  text: { fontSize: 13, fontWeight: '700' },
});
