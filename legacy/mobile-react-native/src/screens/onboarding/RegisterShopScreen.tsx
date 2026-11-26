import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { Button, Field, Header, ProgressBar, Screen } from '../../components/ui';
import { PinDots, PinPad } from '../../components/PinPad';
import { RecoveryCodeCard } from '../../components/RecoveryCodeCard';
import { createShop } from '../../db/repo';
import { isWeakPin } from '../../db/pin';
import type { User } from '../../db/types';
import { useI18n } from '../../i18n';
import { checkPhoneAvailable } from '../../sync/syncEngine';
import { normalizePhone } from '../../logic/phone';
import { useSession } from '../../state/session';
import type { RootScreen } from '../../navigation/types';
import { colors, spacing, type } from '../../theme';

type Step = 'details' | 'pin' | 'confirm' | 'recovery';

export default function RegisterShopScreen({ navigation }: RootScreen<'RegisterShop'>) {
  const { startSession } = useSession();
  const { t } = useI18n();
  const [step, setStep] = useState<Step>('details');
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [created, setCreated] = useState<{ admin: User; code: string } | null>(null);

  // Once the shop exists, going back would register it a second time.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (step === 'recovery') e.preventDefault();
      }),
    [navigation, step],
  );

  const validateDetails = async () => {
    const e: Record<string, string> = {};
    if (shopName.trim().length < 2) e.shopName = t('register.errShopName');
    if (ownerName.trim().length < 2) e.ownerName = t('register.errOwnerName');
    if (!normalizePhone(phone)) e.phone = t('register.errPhone');
    setErrors(e);
    if (Object.keys(e).length > 0) return;

    // One phone number = one shop. Online, refuse a number another shop already uses.
    setChecking(true);
    const available = await checkPhoneAvailable(normalizePhone(phone)!);
    setChecking(false);
    if (available === false) {
      setErrors({ phone: t('register.errPhoneTaken') });
      return;
    }
    setStep('pin');
  };

  const onPinDigit = (d: string) => {
    setPinError(null);
    if (step === 'pin') {
      const next = (pin + d).slice(0, 4);
      setPin(next);
      if (next.length === 4) {
        if (isWeakPin(next)) {
          setPinError(t('pin.weak'));
          setTimeout(() => setPin(''), 350);
        } else {
          setTimeout(() => setStep('confirm'), 200);
        }
      }
    } else {
      const next = (confirm + d).slice(0, 4);
      setConfirm(next);
      if (next.length === 4) void finish(next);
    }
  };

  const onPinDelete = () => {
    if (step === 'pin') setPin((p) => p.slice(0, -1));
    else setConfirm((p) => p.slice(0, -1));
  };

  const finish = async (confirmPin: string) => {
    if (confirmPin !== pin) {
      setPinError(t('pin.mismatch'));
      setTimeout(() => {
        setConfirm('');
        setPin('');
        setStep('pin');
      }, 600);
      return;
    }
    setSaving(true);
    try {
      const { admin, recoveryCode } = await createShop({
        shopName,
        ownerName,
        phone: normalizePhone(phone)!,
        location,
        pin,
      });
      setCreated({ admin, code: recoveryCode });
      setStep('recovery');
    } catch (err) {
      setPinError((err as Error).message);
      setSaving(false);
    }
  };

  const progress = step === 'details' ? 0.25 : step === 'pin' ? 0.5 : step === 'confirm' ? 0.75 : 1;

  if (step === 'recovery' && created) {
    return (
      <Screen scroll>
        <ProgressBar value={progress} />
        <View style={{ height: spacing.xl }} />
        <RecoveryCodeCard
          code={created.code}
          shopName={shopName}
          doneLabel={t('register.openShop')}
          onDone={() => void startSession(created.admin, pin)}
        />
      </Screen>
    );
  }

  if (step !== 'details') {
    return (
      <Screen>
        <Header
          title=""
          onBack={() => {
            setPin('');
            setConfirm('');
            setStep(step === 'confirm' ? 'pin' : 'details');
          }}
        />
        <ProgressBar value={progress} />
        <View style={styles.pinTop}>
          <Text style={[type.title, { textAlign: 'center' }]}>
            {step === 'pin' ? t('register.createPin') : t('register.confirmPin')}
          </Text>
          <Text style={[type.caption, styles.center]}>
            {step === 'pin' ? t('register.createPinHelp') : t('register.confirmPinHelp')}
          </Text>
          <PinDots length={4} filled={step === 'pin' ? pin.length : confirm.length} error={!!pinError} />
          <Text style={[type.caption, styles.center, { color: colors.danger, minHeight: 20 }]}>{pinError ?? ''}</Text>
        </View>
        <PinPad onDigit={onPinDigit} onDelete={onPinDelete} disabled={saving} />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={t('register.title')} subtitle={t('register.step1')} onBack={() => navigation.goBack()} />
        <ProgressBar value={progress} />
        <View style={{ height: spacing.xl }} />
        <Field
          label={t('register.shopName')}
          icon="storefront-outline"
          placeholder={t('register.shopNamePlaceholder')}
          value={shopName}
          onChangeText={setShopName}
          error={errors.shopName}
          autoCapitalize="words"
        />
        <Field
          label={t('register.ownerName')}
          icon="person-outline"
          placeholder={t('register.ownerNamePlaceholder')}
          value={ownerName}
          onChangeText={setOwnerName}
          error={errors.ownerName}
          autoCapitalize="words"
        />
        <Field
          label={t('register.phone')}
          icon="call-outline"
          placeholder={t('register.phonePlaceholder')}
          keyboardType="phone-pad"
          value={phone}
          onChangeText={setPhone}
          error={errors.phone}
          hint={t('register.phoneHint')}
        />
        <Field
          label={t('register.location')}
          icon="location-outline"
          placeholder={t('register.locationPlaceholder')}
          value={location}
          onChangeText={setLocation}
        />
        <Button label={t('common.continue')} icon="arrow-forward" onPress={() => void validateDetails()} loading={checking} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pinTop: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.lg },
  center: { textAlign: 'center', marginTop: spacing.sm, lineHeight: 19 },
});
