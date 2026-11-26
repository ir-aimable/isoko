import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Badge, Button, Card, Field, Header, IconName, Row, Screen, SectionTitle } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { RecoveryCodeCard } from '../../components/RecoveryCodeCard';
import { verifyPin } from '../../db/pin';
import { createRecoveryCode, listUsers, updateMerchant } from '../../db/repo';
import type { User } from '../../db/types';
import { relativeTime } from '../../logic/dates';
import { getApiUrl, setApiUrl, setToken } from '../../sync/api';
import { backupStatus, syncNow } from '../../sync/syncEngine';
import { useLiveQuery, useSyncState } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { LanguagePicker } from '../../components/LanguagePicker';
import { formatPhone } from '../../logic/phone';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing, type } from '../../theme';

export default function SettingsScreen({ navigation }: RootScreen<'Settings'>) {
  const { merchant, user, lock } = useSession();
  const { t } = useI18n();
  const [recoveryPin, setRecoveryPin] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [shownCode, setShownCode] = useState<string | null>(null);

  // FR-15: a new recovery code needs the owner's current PIN.
  const makeRecoveryCode = async () => {
    if (!user) return;
    setRecoveryBusy(true);
    setRecoveryError(null);
    if (!(await verifyPin(recoveryPin, user.pin_hash))) {
      setRecoveryError(t('settings.wrongPin'));
      setRecoveryBusy(false);
      return;
    }
    setShownCode(await createRecoveryCode());
    setRecoveryPin('');
    setRecoveryBusy(false);
  };
  const toast = useToast();
  const sync = useSyncState();
  const [shopName, setShopName] = useState(merchant?.shop_name ?? '');
  const [location, setLocation] = useState(merchant?.location ?? '');
  const [shopPhone, setShopPhone] = useState(formatPhone(merchant?.phone));
  // The shop phone is the cloud login, so it can only change before the first backup.
  const [phoneLocked, setPhoneLocked] = useState(true);
  useEffect(() => {
    void backupStatus().then((b) => setPhoneLocked(b.everBackedUp));
  }, [sync.lastSyncedAt]);
  const [taxRate, setTaxRate] = useState(String(merchant?.tax_rate ?? 0));
  const [threshold, setThreshold] = useState(String(merchant?.low_stock_threshold ?? 5));
  const [server, setServer] = useState('');
  const [saving, setSaving] = useState(false);
  const { data: staff } = useLiveQuery(() => listUsers(), [], [] as User[]);

  useEffect(() => {
    void getApiUrl().then(setServer);
  }, []);

  const saveShop = async () => {
    const tax = Number(taxRate);
    const low = Number(threshold);
    if (shopName.trim().length < 2) return toast(t('register.errShopName'), 'error');
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) return toast(t('settings.errTax'), 'error');
    if (!Number.isInteger(low) || low < 0) return toast(t('settings.errLowStock'), 'error');
    setSaving(true);
    try {
      await updateMerchant({
        shop_name: shopName.trim(),
        location: location.trim() || null,
        tax_rate: tax,
        low_stock_threshold: low,
        ...(phoneLocked ? {} : { phone: shopPhone.replace(/\s/g, '') }),
      });
    } catch (err) {
      setSaving(false);
      return toast((err as Error).message, 'error');
    }
    setSaving(false);
    toast(t('settings.saved'));
    if (sync.phoneConflict) void syncNow(); // try backing up with the new number
    return undefined;
  };

  const saveServer = async () => {
    await setApiUrl(server);
    await setToken(null);
    toast(t('settings.serverUpdated'), 'info');
    void syncNow();
  };

  const statusText = {
    idle: sync.pending ? t('settings.waiting', { count: sync.pending }) : t('logout.safeTitle'),
    syncing: t('settings.syncingNow'),
    offline: t('settings.offline'),
    error: sync.message ?? t('settings.syncFailed'),
    not_linked: t('settings.notLinked'),
  }[sync.status];

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={t('settings.title')} onBack={() => navigation.goBack()} />

        {/* Cloud sync - FR-13 */}
        <Card>
          <Row style={{ gap: spacing.md }}>
            <View style={[styles.syncIcon, { backgroundColor: sync.status === 'error' ? colors.dangerSoft : colors.primarySoft }]}>
              <Ionicons
                name={sync.status === 'offline' ? 'cloud-offline' : sync.status === 'error' ? 'warning' : 'cloud-done'}
                size={24}
                color={sync.status === 'error' ? colors.danger : colors.primary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong}>{t('settings.cloudBackup')}</Text>
              <Text style={type.caption}>{statusText}</Text>
              <Text style={type.caption}>{t('settings.lastSynced', { when: relativeTime(sync.lastSyncedAt) })}</Text>
            </View>
          </Row>
          <Button label={t('settings.syncNow')} icon="sync" variant="secondary" size="md" onPress={() => void syncNow()} loading={sync.status === 'syncing'} style={{ marginTop: spacing.lg }} />
        </Card>

        <SectionTitle title={t('language.title')} />
        <Card>
          <LanguagePicker />
        </Card>

        <SectionTitle title={t('settings.shop')} />
        <Card>
          <Field label={t('register.shopName')} icon="storefront-outline" value={shopName} onChangeText={setShopName} />
          <Field
            label={t('restore.shopPhone')}
            icon="call-outline"
            keyboardType="phone-pad"
            value={shopPhone}
            onChangeText={setShopPhone}
            editable={!phoneLocked}
            error={sync.phoneConflict ? t('settings.phoneTaken') : null}
            hint={phoneLocked ? t('settings.phoneLockedHint') : t('settings.phoneHint')}
          />
          <Field label={t('settings.location')} icon="location-outline" value={location} onChangeText={setLocation} />
          <Row style={{ gap: spacing.md }}>
            <Field label={t('settings.tax')} keyboardType="decimal-pad" value={taxRate} onChangeText={setTaxRate} style={{ flex: 1 }} hint={t('settings.taxHint')} />
            <Field label={t('settings.lowStockAt')} keyboardType="number-pad" value={threshold} onChangeText={setThreshold} style={{ flex: 1 }} hint={t('settings.lowStockHint')} />
          </Row>
          <Button label={t('settings.saveShop')} size="md" onPress={saveShop} loading={saving} />
        </Card>

        <SectionTitle title={t('settings.staff')} action={t('settings.addAttendant')} onAction={() => navigation.navigate('StaffForm', {})} />
        <Card style={{ paddingVertical: spacing.xs }}>
          {staff.map((u, i) => (
            <Pressable
              key={u.id}
              onPress={() => navigation.navigate('StaffForm', { userId: u.id })}
              style={[styles.staffRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
            >
              <Avatar name={u.name} size={40} />
              <View style={{ flex: 1, marginLeft: spacing.md }}>
                <Text style={type.bodyStrong}>{u.name}{u.id === user?.id ? ` (${t('common.you')})` : ''}</Text>
                <Text style={type.caption}>{u.role === 'admin' ? t('settings.fullAccess') : t('settings.salesOnly')}</Text>
              </View>
              <Badge
                label={u.role === 'admin' ? t('roles.admin') : t('roles.attendant')}
                color={u.role === 'admin' ? colors.primary : colors.info}
                soft={u.role === 'admin' ? colors.primarySoft : colors.infoSoft}
              />
            </Pressable>
          ))}
        </Card>

        <SectionTitle title={t('forgot.code')} />
        <Card>
          <Row style={{ gap: spacing.md, alignItems: 'flex-start' }}>
            <View style={[styles.syncIcon, { backgroundColor: merchant?.recovery_hash ? colors.primarySoft : colors.warningSoft }]}>
              <Ionicons name="key" size={22} color={merchant?.recovery_hash ? colors.primary : colors.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong}>{merchant?.recovery_hash ? t('settings.recoverySet') : t('settings.recoveryNone')}</Text>
              <Text style={[type.caption, { lineHeight: 18 }]}>
                {merchant?.recovery_hash ? t('settings.recoverySetText') : t('settings.recoveryNoneText')}
              </Text>
            </View>
          </Row>
          <Field
            label={t('settings.yourPin')}
            icon="lock-closed-outline"
            placeholder={t('settings.yourPin')}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
            value={recoveryPin}
            onChangeText={(t) => {
              setRecoveryError(null);
              setRecoveryPin(t.replace(/\D/g, ''));
            }}
            error={recoveryError}
            style={{ marginTop: spacing.lg, marginBottom: spacing.md }}
          />
          <Button
            label={merchant?.recovery_hash ? t('settings.newRecovery') : t('settings.createRecovery')}
            icon="key-outline"
            variant="secondary"
            size="md"
            onPress={makeRecoveryCode}
            loading={recoveryBusy}
            disabled={recoveryPin.length !== 4}
          />
        </Card>

        <SectionTitle title={t('settings.server')} />
        <Card>
          <Field label={t('restore.serverUrl')} icon="server-outline" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={server} onChangeText={setServer} hint={t('settings.serverHint')} />
          <Button label={t('settings.saveServer')} variant="outline" size="md" onPress={saveServer} />
        </Card>

        <SectionTitle title={t('settings.account')} />
        <Card style={{ paddingVertical: spacing.xs }}>
          <SettingRow icon="lock-closed-outline" label={t('settings.lockApp')} onPress={lock} />
          <SettingRow
            icon="information-circle-outline"
            label={t('settings.shopPhone')}
            value={formatPhone(merchant?.phone)}
            onPress={() => Alert.alert(t('settings.shopPhone'), t('settings.shopPhoneInfo', { phone: formatPhone(merchant?.phone) }))}
          />
        </Card>
      </Screen>
      <Modal visible={!!shownCode} animationType="slide" onRequestClose={() => undefined}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
            {shownCode ? (
              <RecoveryCodeCard
                code={shownCode}
                shopName={merchant?.shop_name}
                title={t('recovery.yourNewTitle')}
                doneLabel={t('common.done')}
                onDone={() => {
                  setShownCode(null);
                  toast(t('settings.recoverySaved'));
                }}
              />
            ) : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function SettingRow({ icon, label, value, onPress }: { icon: IconName; label: string; value?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.settingRow}>
      <Ionicons name={icon} size={22} color={colors.inkSoft} />
      <Text style={[type.bodyStrong, { flex: 1, marginLeft: spacing.md }]}>{label}</Text>
      {value ? <Text style={type.caption}>{value}</Text> : <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  syncIcon: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  staffRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  settingRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.lg },
});
