import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { Button, Field, Header, Screen } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { deleteCustomer, getCustomer, saveCustomer } from '../../db/repo';
import { formatMoney } from '../../logic/money';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { formatPhone, normalizePhone } from '../../logic/phone';
import type { RootScreen } from '../../navigation/types';
import { spacing } from '../../theme';

// FR-07: register credit customers and set a credit limit (admin only).
export default function CustomerFormScreen({ navigation, route }: RootScreen<'CustomerForm'>) {
  const customerId = route.params?.customerId;
  const { merchant } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [limit, setLimit] = useState('');
  const [opening, setOpening] = useState('');
  const [debt, setDebt] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const cur = merchant?.currency ?? 'RWF';
  const editing = !!customerId;

  useEffect(() => {
    if (!customerId) return;
    void getCustomer(customerId).then((c) => {
      if (!c) return;
      setName(c.name);
      setPhone(formatPhone(c.phone));
      setLimit(String(c.credit_ceiling));
      setOpening(String(c.opening_balance));
      setDebt(c.current_debt);
    });
  }, [customerId]);

  const save = async () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = t('customerForm.errName');
    if (phone.trim() && !normalizePhone(phone)) e.phone = t('customerForm.errPhone');
    const limitNum = Number(limit || 0);
    if (!Number.isFinite(limitNum) || limitNum < 0) e.limit = t('customerForm.errAmount');
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    await saveCustomer({
      id: customerId,
      name,
      phone: normalizePhone(phone),
      credit_ceiling: limitNum,
      opening_balance: Number(opening || 0),
    });
    toast(editing ? t('customerForm.updated') : t('customerForm.added'));
    navigation.goBack();
  };

  const remove = () => {
    if (debt > 0) {
      Alert.alert(t('customerForm.stillOwesTitle'), t('customerForm.stillOwesText', { name, amount: formatMoney(debt, cur) }));
      return;
    }
    Alert.alert(t('customerForm.deleteTitle'), t('customerForm.deleteText', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await deleteCustomer(customerId!);
          toast(t('customerForm.deleted'));
          navigation.popToTop();
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={editing ? t('customerForm.editTitle') : t('customers.new')} onBack={() => navigation.goBack()} />
        <Field label={t('customerForm.name')} icon="person-outline" placeholder={t('customerForm.namePlaceholder')} value={name} onChangeText={setName} error={errors.name} autoCapitalize="words" />
        <Field label={t('register.phone')} icon="call-outline" keyboardType="phone-pad" placeholder={t('register.phonePlaceholder')} value={phone} onChangeText={setPhone} error={errors.phone} />
        <Field
          label={t('customerForm.limit', { currency: cur })}
          icon="shield-checkmark-outline"
          keyboardType="number-pad"
          placeholder={t('customerForm.limitPlaceholder')}
          value={limit}
          onChangeText={(t) => setLimit(t.replace(/\D/g, ''))}
          error={errors.limit}
          hint={t('customerForm.limitHint')}
        />
        <Field
          label={t('customerForm.opening', { currency: cur })}
          icon="book-outline"
          keyboardType="number-pad"
          placeholder="0"
          value={opening}
          onChangeText={(t) => setOpening(t.replace(/\D/g, ''))}
          hint={t('customerForm.openingHint')}
        />
        <Button label={editing ? t('common.save') : t('home.addCustomer')} icon="checkmark" onPress={save} loading={saving} style={{ marginTop: spacing.sm }} />
        {editing ? <Button label={t('customerForm.delete')} icon="trash-outline" variant="ghost" onPress={remove} style={{ marginTop: spacing.sm }} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
