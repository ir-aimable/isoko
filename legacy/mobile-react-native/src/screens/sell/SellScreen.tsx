import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button, EmptyState, Header, IconButton, Row, Screen, SearchBar } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { listProducts } from '../../db/repo';
import type { Product } from '../../db/types';
import { formatMoney } from '../../logic/money';
import { useCart } from '../../state/cart';
import { useLiveQuery } from '../../state/hooks';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import type { TabScreen } from '../../navigation/types';
import { useBack } from '../../navigation/useBack';
import { colors, radius, shadow, spacing, type } from '../../theme';

export default function SellScreen({ navigation }: TabScreen<'Sell'>) {
  const back = useBack();
  const { merchant, isAdmin } = useSession();
  const { t } = useI18n();
  const cart = useCart();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const { data: products, loading } = useLiveQuery(() => listProducts(search), [search], [] as Product[]);
  const threshold = merchant?.low_stock_threshold ?? 5;
  const currency = merchant?.currency ?? 'RWF';

  const addProduct = (p: Product) => {
    const res = cart.add(p);
    if (res.ok) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toast(res.reason ?? t('sell.cannotAdd'), 'error');
    }
  };

  const renderItem = ({ item: p }: { item: Product }) => {
    const qty = cart.quantityOf(p.id);
    const out = p.stock_qty <= 0;
    const low = !out && p.stock_qty <= threshold;
    return (
      <Pressable
        onPress={() => addProduct(p)}
        onLongPress={() => qty > 0 && cart.setQuantity(p.id, qty - 1)}
        disabled={out}
        accessibilityLabel={`${p.name}, ${formatMoney(p.price, currency)}, ${t('stock.inStock', { count: p.stock_qty })}`}
        style={({ pressed }) => [styles.tile, qty > 0 && styles.tileActive, out && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.97 }] }]}
      >
        <View style={styles.tileTop}>
          <View style={[styles.tileIcon, qty > 0 && { backgroundColor: colors.primary }]}>
            <Text style={[styles.tileInitial, qty > 0 && { color: colors.white }]}>{p.name.charAt(0).toUpperCase()}</Text>
          </View>
          {qty > 0 ? (
            <View style={styles.qtyBadge}>
              <Text style={styles.qtyText}>×{qty}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.tileName} numberOfLines={2}>{p.name}</Text>
        <Text style={styles.tilePrice}>{formatMoney(p.price, currency)}</Text>
        <Text style={[styles.tileStock, out && { color: colors.danger }, low && { color: colors.warning }]}>
          {out ? t('stock.out') : t('stock.inStock', { count: p.stock_qty })}
        </Text>
      </Pressable>
    );
  };

  return (
    <Screen padded={false}>
      <Header
        onBack={back}
        title={t('home.newSale')}
        subtitle={t('sell.subtitle')}
        right={cart.lines.length ? <IconButton icon="trash-outline" color={colors.danger} onPress={cart.clear} accessibilityLabel={t('sell.clearCart')} /> : null}
      />
      <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={t('sell.search')}
          right={
            <Pressable onPress={() => navigation.navigate('Scanner', { mode: 'sell' })} style={styles.scanBtn} accessibilityLabel={t('sell.scan')}>
              <Ionicons name="barcode-outline" size={22} color={colors.white} />
            </Pressable>
          }
        />
      </View>

      <FlatList
        data={products}
        keyExtractor={(p) => p.id}
        numColumns={2}
        renderItem={renderItem}
        columnWrapperStyle={{ gap: spacing.md }}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loading ? undefined : (
            <EmptyState
              icon="cube-outline"
              title={search ? t('sell.noMatch') : t('sell.noProducts')}
              message={search ? t('sell.noMatchText') : t('sell.noProductsText')}
              action={!search && isAdmin ? <Button label={t('home.addProduct')} icon="add" onPress={() => navigation.navigate('ProductForm', {})} /> : undefined}
            />
          )
        }
      />

      {cart.lines.length > 0 ? (
        <Pressable onPress={() => navigation.navigate('Checkout')} style={({ pressed }) => [styles.cartBar, pressed && { opacity: 0.95 }]}>
          <View style={styles.cartCount}>
            <Text style={styles.cartCountText}>{cart.totals.itemCount}</Text>
          </View>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12, fontWeight: '600' }}>
              {t('sell.inCart', { count: cart.totals.itemCount })}
            </Text>
            <Text style={{ color: colors.white, fontSize: 19, fontWeight: '800' }}>{formatMoney(cart.totals.total, currency)}</Text>
          </View>
          <Row style={{ gap: 6 }}>
            <Text style={{ color: colors.white, fontWeight: '800', fontSize: 16 }}>{t('checkout.title')}</Text>
            <Ionicons name="arrow-forward" size={20} color={colors.white} />
          </Row>
        </Pressable>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scanBtn: { marginLeft: spacing.sm, width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  tile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: 'transparent',
    ...shadow.card,
  },
  tileActive: { borderColor: colors.primary },
  tileTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing.sm },
  tileIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  tileInitial: { fontSize: 18, fontWeight: '800', color: colors.primary },
  qtyBadge: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  qtyText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  tileName: { ...type.bodyStrong, minHeight: 40 },
  tilePrice: { fontSize: 16, fontWeight: '800', color: colors.primaryDark, marginTop: 4 },
  tileStock: { ...type.caption, marginTop: 2 },
  cartBar: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.lg,
    backgroundColor: colors.ink,
    borderRadius: radius.lg,
    padding: spacing.md,
    paddingRight: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    ...shadow.raised,
  },
  cartCount: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  cartCountText: { color: colors.white, fontWeight: '800', fontSize: 17 },
});
