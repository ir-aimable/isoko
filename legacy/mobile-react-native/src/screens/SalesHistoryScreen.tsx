import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState, Header, IconButton, Row } from '../components/ui';
import { listSales } from '../db/repo';
import type { SaleWithMeta } from '../db/types';
import { addDays, formatDayLabel, formatTime, startOfDay } from '../logic/dates';
import { formatMoney } from '../logic/money';
import { useLiveQuery } from '../state/hooks';
import { useSession } from '../state/session';
import { useI18n } from '../i18n';
import type { RootScreen } from '../navigation/types';
import { colors, paymentMeta, radius, spacing, type } from '../theme';

export default function SalesHistoryScreen({ navigation }: RootScreen<'SalesHistory'>) {
  const { merchant } = useSession();
  const { t } = useI18n();
  const [day, setDay] = useState(startOfDay(new Date()));
  const isToday = addDays(day, 1).getTime() > Date.now();
  const { data } = useLiveQuery(
    () => listSales(day.toISOString(), addDays(day, 1).toISOString(), 500),
    [day.getTime()],
    [] as SaleWithMeta[],
  );
  const total = data.reduce((s, x) => s + x.total, 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'bottom']}>
      <Header title={t('home.salesHistory')} subtitle={`${t('home.salesCount', { count: data.length })} · ${formatMoney(total, merchant?.currency)}`} onBack={() => navigation.goBack()} />
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
        <IconButton icon="chevron-back" size={40} onPress={() => setDay(addDays(day, -1))} accessibilityLabel={t('reports.previousDay')} />
        <Text style={type.heading}>{formatDayLabel(day)}</Text>
        <IconButton icon="chevron-forward" size={40} color={isToday ? colors.border : colors.ink} onPress={() => !isToday && setDay(addDays(day, 1))} accessibilityLabel={t('reports.nextDay')} />
      </Row>
      <FlatList
        data={data}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm }}
        ListEmptyComponent={<EmptyState icon="receipt-outline" title={t('reports.noSalesDay')} />}
        renderItem={({ item: s }) => {
          const meta = paymentMeta[s.payment_method];
          return (
            <Pressable onPress={() => navigation.navigate('Receipt', { saleId: s.id })} style={styles.row}>
              <View style={[styles.icon, { backgroundColor: meta.soft }]}>
                <Ionicons name={meta.icon} size={18} color={meta.color} />
              </View>
              <View style={{ flex: 1, marginLeft: spacing.md }}>
                <Text style={type.bodyStrong} numberOfLines={1}>
                  {s.customer_name ?? t('sale.items', { count: s.item_count })}
                </Text>
                <Text style={type.caption}>
                  {formatTime(s.created_at)} · {s.receipt_no}
                  {s.user_name ? ` · ${s.user_name}` : ''}
                </Text>
              </View>
              <Text style={type.bodyStrong}>{formatMoney(s.total, '')}</Text>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md },
  icon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
