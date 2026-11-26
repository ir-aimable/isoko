import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../components/Text';
import { Button, Card, Field, Header, ProgressBar, Row, Screen } from '../components/ui';
import { PinDots, PinPad } from '../components/PinPad';
import { RecoveryCodeCard } from '../components/RecoveryCodeCard';
import { getMerchant, getUser } from '../db/repo';
import { isWeakPin } from '../db/pin';
import type { User } from '../db/types';
import { useI18n } from '../i18n';
import { formatRecoveryCode, isCompleteRecoveryCode } from '../logic/recovery';
import { resetOwnerPin, WrongRecoveryCodeError } from '../sync/syncEngine';
import { useSession } from '../state/session';
import type { RootScreen } from '../navigation/types';
import { colors, spacing, type } from '../theme';

type Step = 'code' | 'pin' | 'confirm' | 'done';
const MAX_TRIES = 5;
const LOCK_SECONDS = 60;

// FR-15: the shop owner forgot their PIN and uses the recovery code.
export default function ForgotPinScreen({ navigation, route }: RootScreen<'ForgotPin'>) {
  const { startSession } = useSession();
  const { t } = useI18n();
  const [owner, setOwner] = useState<User | null>(null);
  const [hasCode, setHasCode] = useState(true);
  const [shopName, setShopName] = useState('');
  const [step, setStep] = useState<Step>('code');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [lockedFor, setLockedFor] = useState(0);
  const tries = useRef(0);

  useEffect(() => {
    void (async () => {
      setOwner(await getUser(route.params.userId));
      const m = await getMerchant();
      setHasCode(!!m?.recovery_hash);
      setShopName(m?.shop_name ?? '');
    })();
  }, [route.params.userId]);

  useEffect(() => {
    if (lockedFor <= 0) return undefined;
    const timer = setTimeout(() => setLockedFor((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [lockedFor]);

  // The PIN is already changed once we reach 'done'; don't let "back" skip saving the new code.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (step === 'done') e.preventDefault();
      }),
    [navigation, step],
  );

  const submit = async (finalPin: string) => {
    if (!owner) return;
    setBusy(true);
    setError(null);
    try {
      const res = await resetOwnerPin({ userId: owner.id, code, newPin: finalPin });
      setNewCode(res.newCode);
      setStep('done');
    } catch (err) {
      setPin('');
      setConfirm('');
      if (err instanceof WrongRecoveryCodeError) {
        tries.current += 1;
        if (tries.current >= MAX_TRIES) {
          tries.current = 0;
          setLockedFor(LOCK_SECONDS);
        }
        setError(err.message);
        setStep('code');
      } else {
        setError((err as Error).message);
        setStep('pin');
      }
    } finally {
      setBusy(false);
    }
  };

  const onDigit = (d: string) => {
    setError(null);
    if (step === 'pin') {
      const next = (pin + d).slice(0, 4);
      setPin(next);
      if (next.length === 4) {
        if (isWeakPin(next)) {
          setError(t('pin.weak'));
          setTimeout(() => setPin(''), 350);
        } else {
          setTimeout(() => setStep('confirm'), 200);
        }
      }
    } else if (step === 'confirm') {
      const next = (confirm + d).slice(0, 4);
      setConfirm(next);
      if (next.length === 4) {
        if (next !== pin) {
          setError(t('pin.mismatch'));
          setTimeout(() => {
            setPin('');
            setConfirm('');
            setStep('pin');
          }, 600);
        } else {
          void submit(next);
        }
      }
    }
  };

  const progress = { code: 0.25, pin: 0.5, confirm: 0.75, done: 1 }[step];

  if (step === 'done' && newCode && owner) {
    return (
      <Screen scroll>
        <ProgressBar value={1} />
        <Card style={{ marginTop: spacing.lg, marginBottom: spacing.xl, backgroundColor: colors.successSoft }}>
          <Row style={{ gap: spacing.sm }}>
            <Ionicons name="checkmark-circle" size={22} color={colors.success} />
            <Text style={[type.bodyStrong, { color: colors.success, flex: 1 }]}>{t('forgot.pinSet')}</Text>
          </Row>
        </Card>
        <RecoveryCodeCard
          code={newCode}
          shopName={shopName}
          title={t('recovery.saveNewTitle')}
          doneLabel={t('register.openShop')}
          onDone={() => void startSession(owner, pin)}
        />
      </Screen>
    );
  }

  if (step === 'pin' || step === 'confirm') {
    return (
      <Screen>
        <Header title="" onBack={() => { setPin(''); setConfirm(''); setStep(step === 'confirm' ? 'pin' : 'code'); }} />
        <ProgressBar value={progress} />
        <View style={styles.pinTop}>
          <Text style={[type.title, { textAlign: 'center' }]}>{step === 'pin' ? t('forgot.choosePin') : t('forgot.confirmPin')}</Text>
          <Text style={[type.caption, styles.center]}>{step === 'pin' ? t('forgot.choosePinHelp') : t('forgot.confirmPinHelp')}</Text>
          <PinDots length={4} filled={step === 'pin' ? pin.length : confirm.length} error={!!error} />
          <Text style={[type.caption, styles.center, { color: colors.danger, minHeight: 20 }]}>{busy ? t('forgot.saving') : error ?? ''}</Text>
        </View>
        <PinPad onDigit={onDigit} onDelete={() => (step === 'pin' ? setPin((p) => p.slice(0, -1)) : setConfirm((p) => p.slice(0, -1)))} disabled={busy} />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={t('forgot.title')} subtitle={owner ? t('forgot.resetFor', { name: owner.name }) : undefined} onBack={() => navigation.goBack()} />
        <ProgressBar value={progress} />
        <View style={{ height: spacing.xl }} />

        {!hasCode ? (
          <Card style={{ backgroundColor: colors.warningSoft }}>
            <Row style={{ gap: spacing.md, alignItems: 'flex-start' }}>
              <Ionicons name="warning" size={22} color={colors.warning} />
              <Text style={[type.body, { flex: 1, color: colors.inkSoft, lineHeight: 21 }]}>
                {t('forgot.noCode')}
              </Text>
            </Row>
          </Card>
        ) : null}

        <Text style={[type.body, { color: colors.inkSoft, lineHeight: 21, marginVertical: spacing.lg }]}>
          {t('forgot.enterCode')}
        </Text>
        <Field
          label={t('forgot.code')}
          icon="key-outline"
          placeholder="XXXX-XXXX-XXXX"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={14}
          value={code}
          onChangeText={(v) => {
            setError(null);
            setCode(formatRecoveryCode(v));
          }}
          error={lockedFor > 0 ? t('forgot.tooManyCodes', { s: lockedFor }) : error}
        />
        <Button
          label={t('common.continue')}
          icon="arrow-forward"
          onPress={() => setStep('pin')}
          disabled={!isCompleteRecoveryCode(code) || lockedFor > 0}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pinTop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg },
  center: { textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
});
