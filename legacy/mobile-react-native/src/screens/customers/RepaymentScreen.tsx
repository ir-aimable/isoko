import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import * as Haptics from 'expo-haptics';
import { Avatar, Button, Card, Field, Header, KeyValue, Row, Screen, Segmented } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { createRepayment, getCustomer } from '../../db/repo';
import type { CustomerWithDebt, RepaymentMethod } from '../../db/types';
import { formatMoney } from '../../logic/money';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing, type } from '../../theme';

// FR-09: record customer repayments and update the outstanding balance.
export default function RepaymentScreen({ navigation, route }: RootScreen<'Repayment'>) {
  const { customerId } = route.params;
  const { merchant, user } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<RepaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const cur = merchant?.currency ?? 'RWF';
  const { data: c } = useLiveQuery(() => getCustomer(customerId), [customerId], null as CustomerWithDebt | null);

  if (!c) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  const value = Number(amount || 0);
  const remaining = c.current_debt - value;

  const save = async () => {
    if (value <= 0) return setError(t('repayment.errAmount'));
    if (value > c.current_debt) return setError(t('repayment.errTooMuch', { amount: formatMoney(c.current_debt, cur) }));
    setSaving(true);
    await createRepayment({ customerId, userId: user!.id, amount: value, method, note });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast(t('repayment.received', { amount: formatMoney(value, cur), name: c.name }));
    navigation.goBack();
    return undefined;
  };

  const quick = [0.25, 0.5, 1].map((f) => Math.round(c.current_debt * f)).filter((v, i, a) => v > 0 && a.indexOf(v) === i);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={t('repayment.title')} onBack={() => navigation.goBack()} />
        <Card style={{ marginBottom: spacing.xl }}>
          <Row style={{ gap: spacing.md }}>
            <Avatar name={c.name} />
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong}>{c.name}</Text>
              <Text style={type.caption}>{t('repayment.owes', { amount: formatMoney(c.current_debt, cur) })}</Text>
            </View>
          </Row>
        </Card>

        <Field
          label={t('repayment.amount', { currency: cur })}
          icon="cash-outline"
          keyboardType="number-pad"
          placeholder="0"
          value={amount}
          onChangeText={(t) => {
            setError(null);
            setAmount(t.replace(/\D/g, ''));
          }}
          error={error}
          style={{ marginBottom: spacing.md }}
        />
        <Row style={{ gap: spacing.sm, marginBottom: spacing.xl }}>
          {quick.map((v, i) => (
            <Pressable key={v} onPress={() => setAmount(String(v))} style={styles.chip}>
              <Text style={styles.chipText}>{i === quick.length - 1 ? t('repayment.full', { amount: formatMoney(v, '') }) : formatMoney(v, '')}</Text>
            </Pressable>
          ))}
        </Row>

        <Text style={[type.label, { marginBottom: spacing.sm }]}>{t('repayment.paidWith')}</Text>
        <Segmented<RepaymentMethod>
          value={method}
          onChange={setMethod}
          options={[
            { value: 'cash', label: t('payment.cash'), icon: 'cash-outline', color: colors.cash },
            { value: 'momo', label: t('payment.momo'), icon: 'phone-portrait-outline', color: colors.momo },
          ]}
        />
        <Field label={t('repayment.note')} icon="create-outline" placeholder={t('repayment.notePlaceholder')} value={note} onChangeText={setNote} style={{ marginTop: spacing.xl }} />

        {value > 0 && value <= c.current_debt ? (
          <Card style={{ marginBottom: spacing.lg, backgroundColor: colors.successSoft }}>
            <KeyValue label={t('repayment.balanceNow')} value={formatMoney(c.current_debt, cur)} />
            <KeyValue label={t('home.repayment')} value={`− ${formatMoney(value, cur)}`} color={colors.success} />
            <KeyValue label={t('repayment.newBalance')} value={formatMoney(remaining, cur)} strong />
          </Card>
        ) : null}

        <Button label={t('repayment.save')} icon="checkmark-circle" onPress={save} loading={saving} disabled={!value} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, backgroundColor: colors.surface, justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  chipText: { fontWeight: '700', color: colors.ink },
});
