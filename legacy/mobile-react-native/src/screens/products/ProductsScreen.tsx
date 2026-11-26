import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Button, EmptyState, Header, IconButton, Row, Screen, SearchBar, Segmented } from '../../components/ui';
import { listProducts } from '../../db/repo';
import type { Product } from '../../db/types';
import { formatMoney } from '../../logic/money';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import type { TabScreen } from '../../navigation/types';
import { useBack } from '../../navigation/useBack';
import { colors, radius, shadow, spacing, type } from '../../theme';

type Filter = 'all' | 'low' | 'out';

export default function ProductsScreen({ navigation }: TabScreen<'Products'>) {
  const back = useBack();
  const { merchant, isAdmin } = useSession();
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const { data, loading } = useLiveQuery(() => listProducts(search), [search], [] as Product[]);
  const threshold = merchant?.low_stock_threshold ?? 5;

  const lowCount = data.filter((p) => p.stock_qty > 0 && p.stock_qty <= threshold).length;
  const outCount = data.filter((p) => p.stock_qty <= 0).length;
  const shown = data.filter((p) =>
    filter === 'all' ? true : filter === 'out' ? p.stock_qty <= 0 : p.stock_qty > 0 && p.stock_qty <= threshold,
  );
  const stockValue = data.reduce((s, p) => s + Math.max(0, p.stock_qty) * p.price, 0);

  return (
    <Screen padded={false}>
      <Header
        onBack={back}
        title={t('products.title')}
        subtitle={t('products.subtitle', { count: data.length, value: formatMoney(stockValue, merchant?.currency) })}
        right={isAdmin ? <IconButton icon="add" background={colors.primary} color={colors.white} onPress={() => navigation.navigate('ProductForm', {})} accessibilityLabel={t('home.addProduct')} /> : null}
      />
      <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md, marginBottom: spacing.md }}>
        <SearchBar value={search} onChangeText={setSearch} placeholder={t('products.search')} />
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('products.filterAll') },
            { value: 'low', label: t('products.filterLow', { n: lowCount }) },
            { value: 'out', label: t('products.filterOut', { n: outCount }) },
          ]}
        />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40, gap: spacing.sm }}
        ListEmptyComponent={
          loading ? undefined : (
            <EmptyState
              icon="cube-outline"
              title={data.length === 0 ? t('sell.noProducts') : t('products.nothingHere')}
              message={data.length === 0 ? t('products.emptyText') : t('products.noMatchFilter')}
              action={data.length === 0 && isAdmin ? <Button label={t('products.addFirst')} icon="add" onPress={() => navigation.navigate('ProductForm', {})} /> : undefined}
            />
          )
        }
        renderItem={({ item: p }) => {
          const out = p.stock_qty <= 0;
          const low = !out && p.stock_qty <= threshold;
          return (
            <Pressable
              disabled={!isAdmin}
              onPress={() => navigation.navigate('ProductForm', { productId: p.id })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.icon}>
                <Text style={styles.initial}>{p.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1, marginLeft: spacing.md }}>
                <Text style={type.bodyStrong} numberOfLines={1}>{p.name}</Text>
                <Row style={{ gap: 6, marginTop: 2 }}>
                  {p.barcode ? <Ionicons name="barcode-outline" size={14} color={colors.muted} /> : null}
                  <Text style={type.caption} numberOfLines={1}>{p.barcode ?? t('products.noBarcode')}</Text>
                </Row>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[type.bodyStrong, { color: colors.primaryDark }]}>{formatMoney(p.price, merchant?.currency)}</Text>
                <Badge
                  label={out ? t('stock.out') : t('stock.inStock', { count: p.stock_qty })}
                  color={out ? colors.danger : low ? colors.warning : colors.success}
                  soft={out ? colors.dangerSoft : low ? colors.warningSoft : colors.successSoft}
                />
              </View>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow.card },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 18, fontWeight: '800', color: colors.primary },
});
