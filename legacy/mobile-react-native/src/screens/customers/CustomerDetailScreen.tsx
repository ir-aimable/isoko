import React from 'react';
import { FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Button, Card, EmptyState, Header, IconButton, ProgressBar, Row } from '../../components/ui';
import { customerLedger, getCustomer, LedgerEntry } from '../../db/repo';
import type { CustomerWithDebt } from '../../db/types';
import { creditUsage } from '../../logic/credit';
import { formatDateTime } from '../../logic/dates';
import { formatMoney } from '../../logic/money';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { formatPhone } from '../../logic/phone';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing, type } from '../../theme';

export default function CustomerDetailScreen({ navigation, route }: RootScreen<'CustomerDetail'>) {
  const { customerId } = route.params;
  const { merchant, isAdmin } = useSession();
  const { t } = useI18n();
  const cur = merchant?.currency ?? 'RWF';
  const { data } = useLiveQuery(
    async () => ({ customer: await getCustomer(customerId), ledger: await customerLedger(customerId) }),
    [customerId],
    { customer: null as CustomerWithDebt | null, ledger: [] as LedgerEntry[] },
  );
  const c = data.customer;
  if (!c) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  const usage = creditUsage(c.current_debt, c.credit_ceiling);
  const available = Math.max(0, c.credit_ceiling - c.current_debt);
  const barColor = usage >= 1 ? colors.danger : usage >= 0.8 ? colors.warning : colors.primary;

  const remind = () => {
    if (!c.phone) return;
    const msg = t('customerDetail.reminder', { name: c.name, shop: merchant?.shop_name ?? '', balance: formatMoney(c.current_debt, cur) });
    void Linking.openURL(`sms:${c.phone}?body=${encodeURIComponent(msg)}`);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'bottom']}>
      <Header
        title={t('customerDetail.title')}
        onBack={() => navigation.goBack()}
        right={isAdmin ? <IconButton icon="create-outline" onPress={() => navigation.navigate('CustomerForm', { customerId })} accessibilityLabel={t('customerForm.editTitle')} /> : null}
      />
      <FlatList
        data={data.ledger}
        keyExtractor={(e) => `${e.kind}-${e.id}`}
        contentContainerStyle={{ padding: spacing.lg, paddingTop: 0, paddingBottom: 40 }}
        ListHeaderComponent={
          <>
            <Card>
              <Row style={{ gap: spacing.md }}>
                <Avatar name={c.name} size={56} />
                <View style={{ flex: 1 }}>
                  <Text style={type.title}>{c.name}</Text>
                  <Text style={type.caption}>{c.phone ? formatPhone(c.phone) : t('customerDetail.noPhone')}</Text>
                </View>
                {c.phone ? (
                  <Row style={{ gap: spacing.sm }}>
                    <IconButton icon="chatbubble-outline" size={40} background={colors.primarySoft} color={colors.primary} onPress={remind} accessibilityLabel={t('customerDetail.sms')} />
                    <IconButton icon="call-outline" size={40} background={colors.primarySoft} color={colors.primary} onPress={() => Linking.openURL(`tel:${c.phone}`)} accessibilityLabel={t('customerDetail.call')} />
                  </Row>
                ) : null}
              </Row>

              <View style={styles.debtBox}>
                <Text style={type.label}>{t('customerDetail.balance')}</Text>
                <Text style={[styles.debt, { color: c.current_debt > 0 ? colors.credit : colors.success }]}>
                  {formatMoney(c.current_debt, cur)}
                </Text>
                <ProgressBar value={usage} color={barColor} height={10} />
                <Row style={{ justifyContent: 'space-between', marginTop: spacing.sm }}>
                  <Text style={type.caption}>{t('customerDetail.limit', { amount: formatMoney(c.credit_ceiling, cur) })}</Text>
                  <Text style={[type.caption, { color: available > 0 ? colors.success : colors.danger, fontWeight: '700' }]}>
                    {t('customerDetail.available', { amount: formatMoney(available, cur) })}
                  </Text>
                </Row>
              </View>

              <Button
                label={t('repayment.title')}
                icon="wallet-outline"
                onPress={() => navigation.navigate('Repayment', { customerId })}
                disabled={c.current_debt <= 0}
                style={{ marginTop: spacing.lg }}
              />
            </Card>
            <Text style={[type.heading, { marginTop: spacing.xl, marginBottom: spacing.md }]}>{t('customerDetail.history')}</Text>
          </>
        }
        ListEmptyComponent={<EmptyState icon="document-text-outline" title={t('customerDetail.noActivity')} message={t('customerDetail.noActivityText')} />}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        renderItem={({ item: e }) => {
          const isSale = e.kind === 'sale';
          return (
            <Pressable
              disabled={!isSale}
              onPress={() => navigation.navigate('Receipt', { saleId: e.id })}
              style={styles.entry}
            >
              <View style={[styles.entryIcon, { backgroundColor: isSale ? colors.warningSoft : colors.successSoft }]}>
                <Ionicons name={isSale ? 'cart-outline' : 'arrow-down-circle-outline'} size={20} color={isSale ? colors.credit : colors.success} />
              </View>
              <View style={{ flex: 1, marginLeft: spacing.md }}>
                <Text style={type.bodyStrong}>{isSale ? t('customerDetail.creditSale') : t('home.repayment')}</Text>
                <Text style={type.caption}>{formatDateTime(e.created_at)} · {isSale ? e.label : t(`payment.${e.label as 'cash' | 'momo'}`)}</Text>
              </View>
              <Text style={[type.bodyStrong, { color: isSale ? colors.credit : colors.success }]}>
                {isSale ? '+' : '−'} {formatMoney(e.amount, '')}
              </Text>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  debtBox: { marginTop: spacing.lg, padding: spacing.lg, borderRadius: radius.md, backgroundColor: colors.background },
  debt: { fontSize: 30, fontWeight: '800', marginTop: 4, marginBottom: spacing.md, letterSpacing: -0.5 },
  entry: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md },
  entryIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
