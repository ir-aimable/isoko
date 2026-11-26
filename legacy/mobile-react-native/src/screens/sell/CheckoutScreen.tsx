import React, { useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Avatar, Button, Card, Divider, EmptyState, Field, Header, KeyValue, ProgressBar, Row, SearchBar } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { createSale, getCustomer, listCustomers } from '../../db/repo';
import type { CustomerWithDebt, PaymentMethod } from '../../db/types';
import { approveCreditSale, creditUsage } from '../../logic/credit';
import { formatMoney, parseAmount } from '../../logic/money';
import { useCart } from '../../state/cart';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { formatPhone } from '../../logic/phone';
import type { RootScreen } from '../../navigation/types';
import { colors, paymentMeta, radius, shadow, spacing, type } from '../../theme';

export default function CheckoutScreen({ navigation }: RootScreen<'Checkout'>) {
  const { merchant, user, isAdmin } = useSession();
  const { t } = useI18n();
  const cart = useCart();
  const toast = useToast();
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [received, setReceived] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const currency = merchant?.currency ?? 'RWF';
  const { total, subtotal, tax } = cart.totals;

  const { data: customer } = useLiveQuery(
    () => (customerId ? getCustomer(customerId) : Promise.resolve(null)),
    [customerId],
    null as CustomerWithDebt | null,
  );

  // FR-08: compare current debt + new sale against the credit limit.
  const credit = useMemo(
    () => (customer ? approveCreditSale({ currentDebt: customer.current_debt, creditCeiling: customer.credit_ceiling }, total) : null),
    [customer, total],
  );

  const receivedAmount = parseAmount(received);
  const change = receivedAmount - total;

  const blocked =
    cart.lines.length === 0 ||
    (method === 'credit' && (!customer || !credit?.approved)) ||
    (method === 'cash' && received !== '' && receivedAmount < total);

  const complete = async () => {
    if (!user || !merchant) return;
    setSaving(true);
    try {
      if (method === 'credit') {
        // Re-check against fresh data right before saving.
        const fresh = customerId ? await getCustomer(customerId) : null;
        const decision = fresh && approveCreditSale({ currentDebt: fresh.current_debt, creditCeiling: fresh.credit_ceiling }, total);
        if (!decision || !decision.approved) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast(t('checkout.limitExceeded'), 'error');
          setSaving(false);
          return;
        }
      }
      const res = await createSale(
        { lines: cart.lines, totals: cart.totals, paymentMethod: method, customerId: method === 'credit' ? customerId : null, userId: user.id },
        merchant.low_stock_threshold,
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      cart.clear();
      navigation.replace('Receipt', {
        saleId: res.saleId,
        justSold: true,
        lowStock: res.lowStock.map((p) => ({ name: p.name, stock_qty: p.stock_qty })),
      });
    } catch (err) {
      toast((err as Error).message, 'error');
      setSaving(false);
    }
  };

  const quickCash = [total, Math.ceil(total / 1000) * 1000, Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000]
    .filter((v, i, a) => v > 0 && a.indexOf(v) === i)
    .slice(0, 4);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <Header title={t('checkout.title')} subtitle={t('sale.items', { count: cart.totals.itemCount })} onBack={() => navigation.goBack()} />
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: 0, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {/* Cart lines */}
          <Card style={{ paddingVertical: spacing.sm }}>
            {cart.lines.length === 0 ? (
              <EmptyState icon="cart-outline" title="Cart is empty" />
            ) : (
              cart.lines.map((l, i) => (
                <View key={l.productId}>
                  {i > 0 ? <Divider /> : null}
                  <Row style={{ paddingVertical: spacing.md }}>
                    <View style={{ flex: 1 }}>
                      <Text style={type.bodyStrong} numberOfLines={1}>{l.name}</Text>
                      <Text style={type.caption}>{t('checkout.each', { price: formatMoney(l.unitPrice, currency) })}</Text>
                    </View>
                    <Row style={styles.stepper}>
                      <Pressable onPress={() => cart.setQuantity(l.productId, l.quantity - 1)} style={styles.stepBtn} accessibilityLabel={t('checkout.removeOne', { name: l.name })}>
                        <Ionicons name={l.quantity === 1 ? 'trash-outline' : 'remove'} size={18} color={l.quantity === 1 ? colors.danger : colors.ink} />
                      </Pressable>
                      <Text style={styles.stepQty}>{l.quantity}</Text>
                      <Pressable
                        onPress={() => cart.setQuantity(l.productId, l.quantity + 1)}
                        disabled={l.quantity >= l.stockQty}
                        style={[styles.stepBtn, l.quantity >= l.stockQty && { opacity: 0.3 }]}
                        accessibilityLabel={t('checkout.addOne', { name: l.name })}
                      >
                        <Ionicons name="add" size={18} color={colors.ink} />
                      </Pressable>
                    </Row>
                    <Text style={[type.bodyStrong, { width: 90, textAlign: 'right' }]}>{formatMoney(l.unitPrice * l.quantity, '')}</Text>
                  </Row>
                </View>
              ))
            )}
          </Card>

          {/* Totals - FR-05 */}
          <Card style={{ marginTop: spacing.md }}>
            <KeyValue label={t('receipt.subtotal')} value={formatMoney(subtotal, currency)} />
            <KeyValue label={t('checkout.taxRate', { rate: merchant?.tax_rate ?? 0 })} value={formatMoney(tax, currency)} />
            <Divider style={{ marginVertical: spacing.sm }} />
            <KeyValue label={t('receipt.total')} value={formatMoney(total, currency)} strong />
          </Card>

          {/* Payment method - FR-06 */}
          <Text style={[type.heading, { marginTop: spacing.xl, marginBottom: spacing.md }]}>{t('checkout.paymentMethod')}</Text>
          <Row style={{ gap: spacing.sm }}>
            {(['cash', 'momo', 'credit'] as const).map((m) => {
              const meta = paymentMeta[m];
              const active = method === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    setMethod(m);
                    if (m === 'credit' && !customerId) setPickerOpen(true);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={[styles.method, active && { borderColor: meta.color, backgroundColor: meta.soft }]}
                >
                  <Ionicons name={meta.icon} size={24} color={active ? meta.color : colors.muted} />
                  <Text style={[styles.methodText, active && { color: colors.ink }]}>{t(`payment.${m}`)}</Text>
                  {active ? (
                    <View style={[styles.check, { backgroundColor: meta.color }]}>
                      <Ionicons name="checkmark" size={12} color={colors.white} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </Row>

          {method === 'cash' ? (
            <Card style={{ marginTop: spacing.md }}>
              <Field
                label={t('checkout.cashReceived')}
                icon="cash-outline"
                keyboardType="number-pad"
                placeholder={formatMoney(total, '')}
                value={received}
                onChangeText={(t) => setReceived(t.replace(/\D/g, ''))}
                style={{ marginBottom: spacing.md }}
              />
              <Row style={{ gap: spacing.sm, flexWrap: 'wrap' }}>
                {quickCash.map((v) => (
                  <Pressable key={v} onPress={() => setReceived(String(v))} style={styles.chip}>
                    <Text style={styles.chipText}>{formatMoney(v, '')}</Text>
                  </Pressable>
                ))}
              </Row>
              {received !== '' ? (
                <View style={[styles.changeBox, change < 0 && { backgroundColor: colors.dangerSoft }]}>
                  <Text style={[type.bodyStrong, { color: change < 0 ? colors.danger : colors.success }]}>
                    {change < 0 ? t('checkout.notEnoughCash') : t('checkout.changeToGive')}
                  </Text>
                  <Text style={{ fontSize: 20, fontWeight: '800', color: change < 0 ? colors.danger : colors.success }}>
                    {formatMoney(Math.abs(change), currency)}
                  </Text>
                </View>
              ) : null}
            </Card>
          ) : null}

          {method === 'momo' ? (
            <Card style={{ marginTop: spacing.md, backgroundColor: colors.infoSoft }}>
              <Row style={{ gap: spacing.md, alignItems: 'flex-start' }}>
                <Ionicons name="information-circle" size={22} color={colors.momo} />
                <Text style={[type.body, { flex: 1, color: colors.inkSoft, lineHeight: 21 }]}>
                  {t('checkout.momoConfirm', { amount: formatMoney(total, currency) })}
                </Text>
              </Row>
            </Card>
          ) : null}

          {method === 'credit' ? (
            <View style={{ marginTop: spacing.md }}>
              <Card onPress={() => setPickerOpen(true)}>
                {customer ? (
                  <Row style={{ gap: spacing.md }}>
                    <Avatar name={customer.name} color={colors.credit} soft={colors.warningSoft} />
                    <View style={{ flex: 1 }}>
                      <Text style={type.bodyStrong}>{customer.name}</Text>
                      <Text style={type.caption}>{customer.phone ? formatPhone(customer.phone) : t('common.noPhone')}</Text>
                    </View>
                    <Text style={[type.bodyStrong, { color: colors.primary }]}>{t('checkout.changeCustomer')}</Text>
                  </Row>
                ) : (
                  <Row style={{ gap: spacing.md }}>
                    <View style={[styles.pickIcon]}>
                      <Ionicons name="person-add-outline" size={20} color={colors.credit} />
                    </View>
                    <Text style={[type.bodyStrong, { flex: 1 }]}>{t('checkout.chooseCustomer')}</Text>
                    <Ionicons name="chevron-forward" size={20} color={colors.muted} />
                  </Row>
                )}
              </Card>

              {customer && credit ? (
                <Card style={{ marginTop: spacing.md }}>
                  <Row style={{ justifyContent: 'space-between', marginBottom: spacing.sm }}>
                    <Text style={type.label}>{t('customers.creditLimit')}</Text>
                    <Text style={type.bodyStrong}>{formatMoney(customer.credit_ceiling, currency)}</Text>
                  </Row>
                  <ProgressBar
                    value={creditUsage(credit.newDebt, customer.credit_ceiling)}
                    color={credit.approved ? colors.credit : colors.danger}
                    height={10}
                  />
                  <View style={{ marginTop: spacing.md }}>
                    <KeyValue label={t('checkout.currentDebt')} value={formatMoney(customer.current_debt, currency)} />
                    <KeyValue label={t('checkout.thisSale')} value={`+ ${formatMoney(total, currency)}`} />
                    <KeyValue label={t('checkout.debtAfter')} value={formatMoney(credit.newDebt, currency)} color={credit.approved ? colors.ink : colors.danger} strong />
                  </View>
                  {!credit.approved ? (
                    <View style={styles.alert} accessibilityRole="alert">
                      <Ionicons name="close-circle" size={24} color={colors.white} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.alertTitle}>{t('checkout.limitExceeded')}</Text>
                        <Text style={styles.alertText}>
                          {t('checkout.overLimit', { over: formatMoney(credit.shortBy, currency), available: formatMoney(credit.available, currency) })}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <Row style={styles.okBox}>
                      <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                      <Text style={[type.bodyStrong, { color: colors.success, flex: 1 }]}>
                        {t('checkout.withinLimit', { left: formatMoney(customer.credit_ceiling - credit.newDebt, currency) })}
                      </Text>
                    </Row>
                  )}
                </Card>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <Button
            label={method === 'credit' && credit && !credit.approved ? t('checkout.blocked') : t('checkout.complete', { total: formatMoney(total, currency) })}
            icon={method === 'credit' && credit && !credit.approved ? 'ban' : 'checkmark-circle'}
            variant={method === 'credit' && credit && !credit.approved ? 'danger' : 'primary'}
            onPress={complete}
            disabled={blocked}
            loading={saving}
          />
        </View>
      </SafeAreaView>

      <CustomerPicker
        visible={pickerOpen}
        currency={currency}
        saleTotal={total}
        canAdd={isAdmin}
        onAdd={() => {
          setPickerOpen(false);
          navigation.navigate('CustomerForm', {});
        }}
        onClose={() => setPickerOpen(false)}
        onPick={(c) => {
          setCustomerId(c.id);
          setPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function CustomerPicker({
  visible,
  currency,
  saleTotal,
  canAdd,
  onAdd,
  onClose,
  onPick,
}: {
  visible: boolean;
  currency: string;
  saleTotal: number;
  canAdd: boolean;
  onAdd: () => void;
  onClose: () => void;
  onPick: (c: CustomerWithDebt) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const { data } = useLiveQuery(() => listCustomers(search), [search, visible], [] as CustomerWithDebt[]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <Header title={t('checkout.chooseCustomerTitle')} right={<Pressable onPress={onClose} hitSlop={10}><Ionicons name="close" size={26} color={colors.ink} /></Pressable>} />
        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
          <SearchBar value={search} onChangeText={setSearch} placeholder={t('customers.search')} />
        </View>
        <FlatList
          data={data}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={canAdd ? <Button label={t('customers.new')} icon="person-add-outline" variant="secondary" size="md" onPress={onAdd} style={{ marginBottom: spacing.sm }} /> : undefined}
          ListEmptyComponent={<EmptyState icon="people-outline" title={t('checkout.noCustomers')} message={canAdd ? t('checkout.noCustomersAdmin') : t('checkout.noCustomersStaff')} />}
          renderItem={({ item: c }) => {
            const decision = approveCreditSale({ currentDebt: c.current_debt, creditCeiling: c.credit_ceiling }, saleTotal);
            return (
              <Card onPress={() => onPick(c)} style={{ padding: spacing.md }}>
                <Row style={{ gap: spacing.md }}>
                  <Avatar name={c.name} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={type.bodyStrong}>{c.name}</Text>
                    <Text style={type.caption}>
                      {t('checkout.owesLimit', { owes: formatMoney(c.current_debt, currency), limit: formatMoney(c.credit_ceiling, '') })}
                    </Text>
                  </View>
                  <Ionicons
                    name={decision.approved ? 'checkmark-circle' : 'alert-circle'}
                    size={22}
                    color={decision.approved ? colors.success : colors.danger}
                  />
                </Row>
              </Card>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  stepper: { backgroundColor: colors.background, borderRadius: radius.pill, padding: 3, marginHorizontal: spacing.sm },
  stepBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  stepQty: { minWidth: 30, textAlign: 'center', fontSize: 16, fontWeight: '800', color: colors.ink },
  method: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  methodText: { marginTop: 6, fontSize: 13, fontWeight: '700', color: colors.muted, textAlign: 'center' },
  check: { position: 'absolute', top: 8, right: 8, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, backgroundColor: colors.background, justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  chipText: { fontWeight: '700', color: colors.ink },
  changeBox: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.successSoft, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pickIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center' },
  alert: { flexDirection: 'row', gap: spacing.md, backgroundColor: colors.danger, borderRadius: radius.md, padding: spacing.md, marginTop: spacing.md },
  alertTitle: { color: colors.white, fontSize: 16, fontWeight: '800' },
  alertText: { color: 'rgba(255,255,255,0.92)', marginTop: 2, lineHeight: 19 },
  okBox: { gap: spacing.sm, backgroundColor: colors.successSoft, padding: spacing.md, borderRadius: radius.md, marginTop: spacing.md },
  footer: { padding: spacing.lg, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, ...shadow.card },
});
