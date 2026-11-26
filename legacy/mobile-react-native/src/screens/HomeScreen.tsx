import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Card, EmptyState, IconButton, IconName, Row, Screen, SectionTitle } from '../components/ui';
import { SyncPill } from '../components/SyncPill';
import { LogoutSheet } from '../components/LogoutSheet';
import { useBack } from '../navigation/useBack';
import { listSales, lowStockProducts, outstandingTotal, salesSummary } from '../db/repo';
import { formatMoney } from '../logic/money';
import { addDays, formatTime, startOfDay } from '../logic/dates';
import { useLiveQuery, useSyncState } from '../state/hooks';
import { useSession } from '../state/session';
import { TKey, useI18n } from '../i18n';
import type { TabScreen } from '../navigation/types';
import { colors, paymentMeta, radius, shadow, spacing, type } from '../theme';

function greetingKey(): TKey {
  const h = new Date().getHours();
  if (h < 12) return 'home.goodMorning';
  if (h < 18) return 'home.goodAfternoon';
  return 'home.goodEvening';
}

export default function HomeScreen({ navigation }: TabScreen<'Home'>) {
  const { merchant, user, isAdmin } = useSession();
  const { t } = useI18n();
  const sync = useSyncState();
  const back = useBack();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const threshold = merchant?.low_stock_threshold ?? 5;

  const { data } = useLiveQuery(
    async () => {
      const from = startOfDay(new Date()).toISOString();
      const to = addDays(startOfDay(new Date()), 1).toISOString();
      const [today, owed, low, recent] = await Promise.all([
        salesSummary(from, to),
        outstandingTotal(),
        lowStockProducts(threshold),
        listSales(from, to, 5),
      ]);
      return { today, owed, low, recent };
    },
    [threshold],
    null as null | {
      today: Awaited<ReturnType<typeof salesSummary>>;
      owed: { total: number; count: number };
      low: Awaited<ReturnType<typeof lowStockProducts>>;
      recent: Awaited<ReturnType<typeof listSales>>;
    },
  );

  const currency = merchant?.currency ?? 'RWF';
  const today = data?.today;
  const split = today && today.total > 0 ? [today.cash / today.total, today.momo / today.total, today.credit / today.total] : [0, 0, 0];

  const actions: { icon: IconName; label: string; color: string; soft: string; onPress: () => void; show: boolean }[] = [
    { icon: 'cart', label: t('home.newSale'), color: colors.primary, soft: colors.primarySoft, onPress: () => navigation.navigate('Sell'), show: true },
    { icon: 'wallet', label: t('home.repayment'), color: colors.credit, soft: colors.warningSoft, onPress: () => navigation.navigate('Customers'), show: true },
    { icon: 'cube', label: t('home.addProduct'), color: colors.info, soft: colors.infoSoft, onPress: () => navigation.navigate('ProductForm', {}), show: isAdmin },
    { icon: 'person-add', label: t('home.addCustomer'), color: '#7C3AED', soft: '#F1EBFE', onPress: () => navigation.navigate('CustomerForm', {}), show: isAdmin },
    { icon: 'receipt', label: t('home.salesHistory'), color: colors.inkSoft, soft: '#EEF1F5', onPress: () => navigation.navigate('SalesHistory'), show: !isAdmin },
  ];

  return (
    <Screen scroll padded={false}>
      <View style={styles.top}>
        <Row style={{ justifyContent: 'space-between' }}>
          {back ? (
            <IconButton icon="arrow-back" onPress={back} accessibilityLabel={t('common.back')} background="rgba(255,255,255,0.14)" color={colors.white} />
          ) : null}
          <View style={{ flex: 1, marginLeft: back ? spacing.md : 0 }}>
            <Text style={styles.hello}>{t(greetingKey(), { name: user?.name.split(' ')[0] ?? '' })}</Text>
            <Text style={styles.shop} numberOfLines={1}>{merchant?.shop_name}</Text>
          </View>
          <Row style={{ gap: spacing.sm }}>
            {isAdmin ? (
              <IconButton icon="settings-outline" onPress={() => navigation.navigate('Settings')} accessibilityLabel={t('settings.title')} background="rgba(255,255,255,0.14)" color={colors.white} />
            ) : null}
            <Pressable
              onPress={() => setLogoutOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={t('logout.button')}
              style={({ pressed }) => [styles.logout, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="log-out-outline" size={18} color={colors.white} />
              <Text style={styles.logoutText}>{t('logout.button')}</Text>
            </Pressable>
          </Row>
        </Row>
        <Row style={{ marginTop: spacing.md }}>
          <SyncPill dark />
        </Row>

        <View style={styles.hero}>
          <Text style={styles.heroLabel}>{t('home.todaysSales')}</Text>
          <Text style={styles.heroValue}>{formatMoney(today?.total ?? 0, currency)}</Text>
          <Text style={styles.heroSub}>{t('home.salesCount', { count: today?.sales_count ?? 0 })}</Text>

          <View style={styles.splitBar}>
            {split.map((v, i) => (
              <View key={i} style={{ flex: v || 0.0001, backgroundColor: [colors.cash, colors.momo, colors.credit][i] }} />
            ))}
          </View>
          <Row style={{ justifyContent: 'space-between', marginTop: spacing.md }}>
            {(['cash', 'momo', 'credit'] as const).map((m) => (
              <View key={m}>
                <Row style={{ gap: 6 }}>
                  <View style={[styles.legendDot, { backgroundColor: paymentMeta[m].color }]} />
                  <Text style={type.caption}>{t(`payment.${m}`)}</Text>
                </Row>
                <Text style={[type.bodyStrong, { marginTop: 2 }]}>{formatMoney(today?.[m] ?? 0, '')}</Text>
              </View>
            ))}
          </Row>
        </View>
      </View>

      <View style={{ paddingHorizontal: spacing.lg }}>
        <View style={styles.actions}>
          {actions.filter((a) => a.show).map((a) => (
            <Pressable key={a.label} onPress={a.onPress} style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}>
              <View style={[styles.actionIcon, { backgroundColor: a.soft }]}>
                <Ionicons name={a.icon} size={22} color={a.color} />
              </View>
              <Text style={styles.actionLabel}>{a.label}</Text>
            </Pressable>
          ))}
        </View>

        {sync.phoneConflict ? (
          <Card
            onPress={isAdmin ? () => navigation.navigate('Settings') : undefined}
            style={{ marginTop: spacing.lg, backgroundColor: colors.dangerSoft }}
          >
            <Row style={{ gap: spacing.md, alignItems: 'flex-start' }}>
              <Ionicons name="warning" size={22} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { color: colors.danger }]}>{t('home.phoneConflictTitle')}</Text>
                <Text style={[type.caption, { lineHeight: 18 }]}>
                  {isAdmin ? t('home.phoneConflictAdmin') : t('home.phoneConflictStaff')}
                </Text>
              </View>
              {isAdmin ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
            </Row>
          </Card>
        ) : null}

        {isAdmin && merchant && !merchant.recovery_hash ? (
          <Card onPress={() => navigation.navigate('Settings')} style={{ marginTop: spacing.lg, backgroundColor: colors.warningSoft }}>
            <Row style={{ gap: spacing.md }}>
              <Ionicons name="key" size={22} color={colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong}>{t('home.recoveryTitle')}</Text>
                <Text style={type.caption}>{t('home.recoveryText')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Row>
          </Card>
        ) : null}

        <Card onPress={() => navigation.navigate('Customers')} style={{ marginTop: spacing.lg }}>
          <Row style={{ gap: spacing.md }}>
            <View style={[styles.alertIcon, { backgroundColor: colors.warningSoft }]}>
              <Ionicons name="time" size={22} color={colors.credit} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.caption}>{t('home.outstanding')}</Text>
              <Text style={[type.heading, { marginTop: 2 }]}>{formatMoney(data?.owed.total ?? 0, currency)}</Text>
            </View>
            <Badge label={t('home.owing', { count: data?.owed.count ?? 0 })} color={colors.credit} soft={colors.warningSoft} />
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Row>
        </Card>

        {data && data.low.length > 0 ? (
          <>
            <SectionTitle title={t('home.lowStock')} action={isAdmin ? t('common.manage') : undefined} onAction={() => navigation.navigate('Products')} />
            <Card style={{ paddingVertical: spacing.sm }}>
              {data.low.slice(0, 4).map((p, i) => (
                <Row key={p.id} style={[styles.lowRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}>
                  <Ionicons name="alert-circle" size={18} color={p.stock_qty <= 0 ? colors.danger : colors.warning} />
                  <Text style={[type.body, { flex: 1, marginLeft: spacing.sm }]} numberOfLines={1}>{p.name}</Text>
                  <Badge
                    label={p.stock_qty <= 0 ? t('stock.out') : t('stock.left', { count: p.stock_qty })}
                    color={p.stock_qty <= 0 ? colors.danger : colors.warning}
                    soft={p.stock_qty <= 0 ? colors.dangerSoft : colors.warningSoft}
                  />
                </Row>
              ))}
              {data.low.length > 4 ? <Text style={[type.caption, { paddingVertical: spacing.sm }]}>{t('home.more', { count: data.low.length - 4 })}</Text> : null}
            </Card>
          </>
        ) : null}

        <SectionTitle title={t('home.recentSales')} action={t('common.seeAll')} onAction={() => navigation.navigate('SalesHistory')} />
        {data && data.recent.length === 0 ? (
          <Card>
            <EmptyState icon="receipt-outline" title={t('home.noSalesTitle')} message={t('home.noSalesText')} />
          </Card>
        ) : (
          <Card style={{ paddingVertical: spacing.xs }}>
            {data?.recent.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => navigation.navigate('Receipt', { saleId: s.id })}
                style={[styles.saleRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
              >
                <View style={[styles.methodIcon, { backgroundColor: paymentMeta[s.payment_method].soft }]}>
                  <Ionicons name={paymentMeta[s.payment_method].icon} size={18} color={paymentMeta[s.payment_method].color} />
                </View>
                <View style={{ flex: 1, marginLeft: spacing.md }}>
                  <Text style={type.bodyStrong} numberOfLines={1}>{s.customer_name ?? t('sale.items', { count: s.item_count })}</Text>
                  <Text style={type.caption}>{formatTime(s.created_at)} · {s.receipt_no}</Text>
                </View>
                <Text style={type.bodyStrong}>{formatMoney(s.total, '')}</Text>
              </Pressable>
            ))}
          </Card>
        )}
      </View>
      <LogoutSheet visible={logoutOpen} onClose={() => setLogoutOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 70,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  hello: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '600' },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  logoutText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  shop: { color: colors.white, fontSize: 22, fontWeight: '800', marginTop: 2 },
  hero: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.lg,
    marginBottom: -70,
    ...shadow.raised,
  },
  heroLabel: { ...type.label },
  heroValue: { fontSize: 32, fontWeight: '800', color: colors.ink, marginTop: 6, letterSpacing: -0.5 },
  heroSub: { ...type.caption, marginTop: 2 },
  splitBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.border, marginTop: spacing.lg, gap: 2 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: 70 + spacing.lg },
  action: {
    flexBasis: '22%',
    flexGrow: 1,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    ...shadow.card,
  },
  actionIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  actionLabel: { fontSize: 12, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  alertIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  lowRow: { paddingVertical: spacing.md },
  saleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md },
  methodIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
