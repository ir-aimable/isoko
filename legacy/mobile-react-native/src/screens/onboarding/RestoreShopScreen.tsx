import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, Header, Row, Screen } from '../../components/ui';
import { RecoveryCodeCard } from '../../components/RecoveryCodeCard';
import { isWeakPin } from '../../db/pin';
import type { User } from '../../db/types';
import { useI18n } from '../../i18n';
import { formatRecoveryCode, isCompleteRecoveryCode } from '../../logic/recovery';
import { normalizePhone } from '../../logic/phone';
import { recoverFromCloud, restoreFromCloud } from '../../sync/syncEngine';
import { getApiUrl, setApiUrl } from '../../sync/api';
import { useSession } from '../../state/session';
import type { RootScreen } from '../../navigation/types';
import { colors, spacing, type } from '../../theme';

type Mode = 'pin' | 'recovery';

export default function RestoreShopScreen({ navigation }: RootScreen<'RestoreShop'>) {
  const { startSession } = useSession();
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>('pin');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newPin2, setNewPin2] = useState('');
  const [server, setServer] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recovered, setRecovered] = useState<{ user: User; code: string; shopName: string } | null>(null);

  useEffect(() => {
    void getApiUrl().then(setServer);
  }, []);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  const restore = async () => {
    setError(null);
    const shopPhone = normalizePhone(phone);
    if (!shopPhone) {
      setError(t('register.errPhone'));
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError(t('pin.enter4'));
      return;
    }
    setLoading(true);
    try {
      await setApiUrl(server);
      const { user } = await restoreFromCloud(shopPhone, pin);
      await startSession(user, pin);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  // FR-15: forgot the PIN on a new phone.
  const recover = async () => {
    setError(null);
    const shopPhone = normalizePhone(phone);
    if (!shopPhone) return setError(t('register.errPhone'));
    if (!/^\d{4}$/.test(newPin)) return setError(t('restore.errChoosePin'));
    if (isWeakPin(newPin)) return setError(t('pin.weak'));
    if (newPin !== newPin2) return setError(t('restore.errPinsDiffer'));
    setLoading(true);
    try {
      await setApiUrl(server);
      const res = await recoverFromCloud(shopPhone, code, newPin);
      setRecovered({ user: res.user, code: res.newCode, shopName: res.merchant.shop_name });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
    return undefined;
  };

  if (recovered) {
    return (
      <Screen scroll>
        <Card style={{ marginTop: spacing.lg, marginBottom: spacing.xl, backgroundColor: colors.successSoft }}>
          <Row style={{ gap: spacing.sm }}>
            <Ionicons name="checkmark-circle" size={22} color={colors.success} />
            <Text style={[type.bodyStrong, { color: colors.success, flex: 1 }]}>{t('restore.restoredWithNewPin')}</Text>
          </Row>
        </Card>
        <RecoveryCodeCard
          code={recovered.code}
          shopName={recovered.shopName}
          title={t('recovery.saveNewTitle')}
          doneLabel={t('register.openShop')}
          onDone={() => void startSession(recovered.user, newPin)}
        />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header
          title={mode === 'pin' ? t('restore.title') : t('restore.forgotTitle')}
          subtitle={mode === 'pin' ? t('restore.subtitle') : t('restore.forgotSubtitle')}
          onBack={() => (mode === 'recovery' ? switchMode('pin') : navigation.goBack())}
        />
        <Card style={{ backgroundColor: colors.infoSoft, marginBottom: spacing.xl }}>
          <Row style={{ gap: spacing.md, alignItems: 'flex-start' }}>
            <Ionicons name="information-circle" size={22} color={colors.info} />
            <Text style={[type.body, { flex: 1, color: colors.inkSoft, lineHeight: 21 }]}>
              {mode === 'pin' ? t('restore.info') : t('restore.forgotInfo')}
            </Text>
          </Row>
        </Card>

        <Field
          label={t('restore.shopPhone')}
          icon="call-outline"
          keyboardType="phone-pad"
          placeholder={t('register.phonePlaceholder')}
          value={phone}
          onChangeText={setPhone}
        />

        {mode === 'pin' ? (
          <>
            <Field
              label={t('restore.pin')}
              icon="lock-closed-outline"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              placeholder="••••"
              value={pin}
              onChangeText={(v) => setPin(v.replace(/\D/g, ''))}
            />
            <Pressable
              onPress={() => switchMode('recovery')}
              hitSlop={8}
              style={{ alignSelf: 'flex-start', marginBottom: spacing.lg }}
              accessibilityRole="button"
            >
              <Text style={[type.bodyStrong, { color: colors.primary }]}>{t('restore.forgot')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Field
              label={t('forgot.code')}
              icon="key-outline"
              placeholder="XXXX-XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={14}
              value={code}
              onChangeText={(v) => setCode(formatRecoveryCode(v))}
            />
            <Row style={{ gap: spacing.md }}>
              <Field
                label={t('restore.newPin')}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                placeholder={t('restore.newPin')}
                value={newPin}
                onChangeText={(v) => setNewPin(v.replace(/\D/g, ''))}
                style={{ flex: 1 }}
              />
              <Field
                label={t('restore.repeatPin')}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                placeholder={t('restore.repeatPin')}
                value={newPin2}
                onChangeText={(v) => setNewPin2(v.replace(/\D/g, ''))}
                style={{ flex: 1 }}
              />
            </Row>
          </>
        )}

        <Pressable onPress={() => setShowServer((s) => !s)} style={{ marginBottom: spacing.lg }}>
          <Row style={{ gap: 6 }}>
            <Ionicons name={showServer ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.muted} />
            <Text style={type.caption}>{t('restore.serverSettings')}</Text>
          </Row>
        </Pressable>
        {showServer ? (
          <Field
            label={t('restore.serverUrl')}
            icon="server-outline"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            value={server}
            onChangeText={setServer}
          />
        ) : null}

        {error ? (
          <View style={{ backgroundColor: colors.dangerSoft, padding: spacing.md, borderRadius: 10, marginBottom: spacing.lg }}>
            <Text style={{ color: colors.danger, fontWeight: '600' }}>{error}</Text>
          </View>
        ) : null}

        {mode === 'pin' ? (
          <Button
            label={t('restore.restoreButton')}
            icon="cloud-download-outline"
            loading={loading}
            onPress={restore}
            disabled={!phone || pin.length !== 4}
          />
        ) : (
          <Button
            label={t('restore.recoverButton')}
            icon="key-outline"
            loading={loading}
            onPress={recover}
            disabled={!phone || !isCompleteRecoveryCode(code) || newPin.length !== 4 || newPin2.length !== 4}
          />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
