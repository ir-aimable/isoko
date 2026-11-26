import React, { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { Button, Field } from './ui';
import { useToast } from './Toast';
import { relativeTime } from '../logic/dates';
import { backupStatus, BackupStatus, syncNow } from '../sync/syncEngine';
import { useI18n } from '../i18n';
import { useSession } from '../state/session';
import { colors, radius, shadow, spacing, type } from '../theme';

/**
 * Logout = remove this shop from the phone and go back to the Welcome screen.
 * Warns about anything not yet backed up and needs the owner's PIN.
 */
export function LogoutSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { logout } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'sync' | 'logout' | null>(null);

  const loadStatus = useCallback(async () => setStatus(await backupStatus()), []);

  useEffect(() => {
    if (!visible) return;
    setPin('');
    setError(null);
    void loadStatus();
  }, [visible, loadStatus]);

  const backUpNow = async () => {
    setBusy('sync');
    await syncNow();
    await loadStatus();
    setBusy(null);
  };

  const confirm = async () => {
    setBusy('logout');
    setError(null);
    const res = await logout(pin);
    if (res.ok) {
      toast(t('logout.done'), 'info');
      return; // the app switches to the Welcome screen
    }
    setError(res.reason);
    setPin('');
    setBusy(null);
  };

  const risk = !status ? null : !status.everBackedUp ? 'never' : status.pending > 0 ? 'pending' : 'safe';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onClose} accessibilityLabel={t('common.close')} />
        <View style={styles.sheet}>
          <View style={styles.iconWrap}>
            <Ionicons name="log-out-outline" size={28} color={colors.danger} />
          </View>
          <Text style={[type.title, { textAlign: 'center' }]}>{t('logout.title')}</Text>
          <Text style={[type.body, styles.lead]}>
            {t('logout.lead')}
          </Text>

          {risk === 'never' ? (
            <Notice
              tone="danger"
              icon="warning"
              title={t('logout.neverTitle')}
              text={t('logout.neverText')}
            />
          ) : risk === 'pending' ? (
            <Notice
              tone="warning"
              icon="cloud-upload-outline"
              title={t('logout.pendingTitle', { count: status!.pending })}
              text={t('logout.pendingText')}
              action={<Button label={t('logout.backUpNow')} icon="sync" variant="secondary" size="md" onPress={backUpNow} loading={busy === 'sync'} />}
            />
          ) : risk === 'safe' ? (
            <Notice
              tone="success"
              icon="cloud-done-outline"
              title={t('logout.safeTitle')}
              text={t('logout.safeText', { when: relativeTime(status!.lastSyncedAt) })}
            />
          ) : null}

          <Field
            label={t('logout.ownerPin')}
            icon="keypad-outline"
            placeholder={t('logout.ownerPin')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
            value={pin}
            onChangeText={(t) => {
              setError(null);
              setPin(t.replace(/\D/g, ''));
            }}
            error={error}
            style={{ marginTop: spacing.lg, marginBottom: spacing.lg }}
          />

          <Button
            label={risk === 'safe' ? t('logout.confirm') : t('logout.confirmAnyway')}
            icon="log-out-outline"
            variant="danger"
            onPress={confirm}
            loading={busy === 'logout'}
            disabled={pin.length !== 4 || busy === 'sync'}
          />
          <Button label={t('common.cancel')} variant="ghost" onPress={onClose} disabled={!!busy} style={{ marginTop: spacing.xs }} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Notice({
  tone,
  icon,
  title,
  text,
  action,
}: {
  tone: 'danger' | 'warning' | 'success';
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  const palette = {
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    success: { bg: colors.successSoft, fg: colors.success },
  }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: palette.bg }]} accessibilityRole={tone === 'success' ? undefined : 'alert'}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
        <Ionicons name={icon} size={20} color={palette.fg} />
        <View style={{ flex: 1 }}>
          <Text style={[type.bodyStrong, { color: palette.fg }]}>{title}</Text>
          <Text style={[type.caption, { color: colors.inkSoft, marginTop: 2, lineHeight: 18 }]}>{text}</Text>
        </View>
      </View>
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    ...shadow.raised,
  },
  iconWrap: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  lead: { textAlign: 'center', color: colors.inkSoft, marginTop: spacing.sm, marginBottom: spacing.lg, lineHeight: 21 },
  notice: { borderRadius: radius.md, padding: spacing.md },
});
