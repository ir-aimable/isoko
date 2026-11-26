import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Button, EmptyState, Header, IconButton, ProgressBar, Row, Screen, SearchBar, Segmented } from '../../components/ui';
import { listCustomers } from '../../db/repo';
import type { CustomerWithDebt } from '../../db/types';
import { creditUsage } from '../../logic/credit';
import { formatMoney } from '../../logic/money';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { formatPhone } from '../../logic/phone';
import type { TabScreen } from '../../navigation/types';
import { useBack } from '../../navigation/useBack';
import { colors, radius, shadow, spacing, type } from '../../theme';

export default function CustomersScreen({ navigation }: TabScreen<'Customers'>) {
  const back = useBack();
  const { merchant, isAdmin } = useSession();
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'owing' | 'all'>('all');
  const { data, loading } = useLiveQuery(() => listCustomers(search, filter === 'owing'), [search, filter], [] as CustomerWithDebt[]);
  const owed = data.reduce((s, c) => s + Math.max(0, c.current_debt), 0);
  const cur = merchant?.currency ?? 'RWF';

  return (
    <Screen padded={false}>
      <Header
        onBack={back}
        title={t('customers.title')}
        subtitle={t('customers.owedToYou', { amount: formatMoney(owed, cur) })}
        right={isAdmin ? <IconButton icon="person-add" background={colors.primary} color={colors.white} onPress={() => navigation.navigate('CustomerForm', {})} accessibilityLabel={t('home.addCustomer')} /> : null}
      />
      <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md, marginBottom: spacing.md }}>
        <SearchBar value={search} onChangeText={setSearch} placeholder={t('customers.search')} />
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('customers.filterAll') },
            { value: 'owing', label: t('customers.filterOwing'), icon: 'time-outline', color: colors.credit },
          ]}
        />
      </View>
      <FlatList
        data={data}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm }}
        ListEmptyComponent={
          loading ? undefined : (
            <EmptyState
              icon="people-outline"
              title={filter === 'owing' ? t('customers.nobodyOwes') : t('customers.empty')}
              message={filter === 'owing' ? t('customers.nobodyOwesText') : t('customers.emptyText')}
              action={filter === 'all' && isAdmin && !search ? <Button label={t('home.addCustomer')} icon="person-add" onPress={() => navigation.navigate('CustomerForm', {})} /> : undefined}
            />
          )
        }
        renderItem={({ item: c }) => {
          const usage = creditUsage(c.current_debt, c.credit_ceiling);
          const barColor = usage >= 1 ? colors.danger : usage >= 0.8 ? colors.warning : colors.primary;
          return (
            <Pressable onPress={() => navigation.navigate('CustomerDetail', { customerId: c.id })} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
              <Row style={{ gap: spacing.md }}>
                <Avatar name={c.name} />
                <View style={{ flex: 1 }}>
                  <Text style={type.bodyStrong} numberOfLines={1}>{c.name}</Text>
                  <Text style={type.caption}>{c.phone ? formatPhone(c.phone) : t('common.noPhone')}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[type.bodyStrong, { color: c.current_debt > 0 ? colors.credit : colors.success }]}>
                    {c.current_debt > 0 ? formatMoney(c.current_debt, cur) : t('customers.paidUp')}
                  </Text>
                  <Text style={type.caption}>{t('customers.ofLimit', { limit: formatMoney(c.credit_ceiling, '') })}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Row>
              <View style={{ marginTop: spacing.md }}>
                <ProgressBar value={usage} color={barColor} height={6} />
              </View>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow.card },
});
