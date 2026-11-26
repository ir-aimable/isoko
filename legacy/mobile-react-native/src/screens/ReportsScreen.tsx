import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Avatar, Button, Card, EmptyState, Header, IconButton, ProgressBar, Row, Screen, SectionTitle, Segmented } from '../components/ui';
import { dailyTotals, listCustomers, repaymentsTotal, salesSummary, topProducts } from '../db/repo';
import type { CustomerWithDebt } from '../db/types';
import { addDays, addMonths, formatDate, formatDayLabel, formatMonth, startOfDay, startOfMonth } from '../logic/dates';
import { formatMoney } from '../logic/money';
import { esc, POPPINS_LINK, POPPINS_STACK } from '../logic/receipt';
import { useLiveQuery } from '../state/hooks';
import { useSession } from '../state/session';
import { useI18n } from '../i18n';
import { formatPhone } from '../logic/phone';
import type { TabScreen } from '../navigation/types';
import { useBack } from '../navigation/useBack';
import { colors, paymentMeta, radius, spacing, type } from '../theme';

type Tab = 'daily' | 'monthly' | 'debtors';

// FR-14: daily and monthly sales reports, and a list of customers with debts.
export default function ReportsScreen({ navigation }: TabScreen<'Reports'>) {
  const back = useBack();
  const { merchant } = useSession();
  const { t } = useI18n();
  const cur = merchant?.currency ?? 'RWF';
  const [tab, setTab] = useState<Tab>('daily');
  const [day, setDay] = useState(startOfDay(new Date()));
  const [month, setMonth] = useState(startOfMonth(new Date()));

  const from = tab === 'monthly' ? month : day;
  const to = tab === 'monthly' ? addMonths(month, 1) : addDays(day, 1);
  const isCurrent = to.getTime() > Date.now();

  const { data } = useLiveQuery(
    async () => {
      const f = from.toISOString();
      const t = to.toISOString();
      const [summary, top, repaid, days, debtors] = await Promise.all([
        salesSummary(f, t),
        topProducts(f, t, 5),
        repaymentsTotal(f, t),
        tab === 'monthly' ? dailyTotals(f, t) : Promise.resolve([]),
        listCustomers('', true),
      ]);
      return { summary, top, repaid, days, debtors };
    },
    [tab, from.getTime()],
    null as null | {
      summary: Awaited<ReturnType<typeof salesSummary>>;
      top: Awaited<ReturnType<typeof topProducts>>;
      repaid: number;
      days: Awaited<ReturnType<typeof dailyTotals>>;
      debtors: CustomerWithDebt[];
    },
  );

  const shift = (n: number) => (tab === 'monthly' ? setMonth(addMonths(month, n)) : setDay(addDays(day, n)));
  const s = data?.summary;
  const totalOwed = data?.debtors.reduce((a, c) => a + c.current_debt, 0) ?? 0;

  const shareDebtors = async () => {
    if (!data || !merchant) return;
    const rows = data.debtors
      .map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(formatPhone(c.phone))}</td><td style="text-align:right">${formatMoney(c.current_debt, '')}</td><td style="text-align:right">${formatMoney(c.credit_ceiling, '')}</td></tr>`)
      .join('');
    const html = `<html><head><meta charset="utf-8"/>${POPPINS_LINK}</head><body style="font-family:${POPPINS_STACK};padding:24px;color:#0F1B2D">
      <h2 style="margin:0">${esc(merchant.shop_name)}</h2><p style="color:#7A8699">${esc(t('reports.debtorsPdfTitle'))} · ${formatDate(new Date())}</p>
      <table style="width:100%;border-collapse:collapse" border="0" cellpadding="8">
      <tr style="background:#F4F6F8"><th align="left">${esc(t('receipt.customer'))}</th><th align="left">${esc(t('reports.phone'))}</th><th align="right">${esc(t('reports.owes'))}</th><th align="right">${esc(t('reports.limit'))}</th></tr>${rows}
      <tr><td colspan="2"><b>${esc(t('receipt.total'))}</b></td><td align="right"><b>${formatMoney(totalOwed, cur)}</b></td><td></td></tr></table></body></html>`;
    const { uri } = await Print.printToFileAsync({ html });
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: t('reports.debtorsPdfTitle') });
  };

  const maxDay = Math.max(1, ...(data?.days.map((d) => d.total) ?? [1]));

  return (
    <Screen scroll padded={false}>
      <Header title={t('reports.title')} onBack={back} subtitle={merchant?.shop_name} />
      <View style={{ paddingHorizontal: spacing.lg }}>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'daily', label: t('reports.daily') },
            { value: 'monthly', label: t('reports.monthly') },
            { value: 'debtors', label: t('reports.debtors') },
          ]}
        />

        {tab !== 'debtors' ? (
          <>
            <Row style={styles.period}>
              <IconButton icon="chevron-back" size={40} onPress={() => shift(-1)} accessibilityLabel={t('reports.previous')} />
              <Text style={type.heading}>{tab === 'monthly' ? formatMonth(month) : formatDayLabel(day)}</Text>
              <IconButton icon="chevron-forward" size={40} onPress={() => !isCurrent && shift(1)} color={isCurrent ? colors.border : colors.ink} accessibilityLabel={t('reports.next')} />
            </Row>

            <Card style={{ backgroundColor: colors.primary }}>
              <Text style={[type.label, { color: 'rgba(255,255,255,0.75)' }]}>{t('reports.totalSales')}</Text>
              <Text style={styles.big}>{formatMoney(s?.total ?? 0, cur)}</Text>
              <Row style={{ gap: spacing.xl, marginTop: spacing.sm }}>
                <View>
                  <Text style={styles.heroCaption}>{t('reports.transactions')}</Text>
                  <Text style={styles.heroValue}>{s?.sales_count ?? 0}</Text>
                </View>
                <View>
                  <Text style={styles.heroCaption}>{t('reports.repaymentsIn')}</Text>
                  <Text style={styles.heroValue}>{formatMoney(data?.repaid ?? 0, '')}</Text>
                </View>
                <View>
                  <Text style={styles.heroCaption}>{t('receipt.tax')}</Text>
                  <Text style={styles.heroValue}>{formatMoney(s?.tax ?? 0, '')}</Text>
                </View>
              </Row>
            </Card>

            <SectionTitle title={t('reports.byMethod')} />
            <Card>
              {(['cash', 'momo', 'credit'] as const).map((m, i) => {
                const v = s?.[m] ?? 0;
                const share = s && s.total > 0 ? v / s.total : 0;
                return (
                  <View key={m} style={{ marginTop: i ? spacing.lg : 0 }}>
                    <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                      <Row style={{ gap: 8 }}>
                        <Ionicons name={paymentMeta[m].icon} size={18} color={paymentMeta[m].color} />
                        <Text style={type.bodyStrong}>{t(`payment.${m}`)}</Text>
                      </Row>
                      <Text style={type.bodyStrong}>
                        {formatMoney(v, cur)} <Text style={type.caption}> {Math.round(share * 100)}%</Text>
                      </Text>
                    </Row>
                    <ProgressBar value={share} color={paymentMeta[m].color} />
                  </View>
                );
              })}
            </Card>

            {tab === 'monthly' && data && data.days.length > 0 ? (
              <>
                <SectionTitle title={t('reports.perDay')} />
                <Card>
                  <View style={styles.chart}>
                    {data.days.map((d) => (
                      <View key={d.day} style={styles.barCol}>
                        <View style={[styles.bar, { height: `${Math.max(4, (d.total / maxDay) * 100)}%` }]} />
                        <Text style={styles.barLabel}>{Number(d.day.slice(8))}</Text>
                      </View>
                    ))}
                  </View>
                  <Text style={[type.caption, { marginTop: spacing.sm }]}>
                    {t('reports.bestDay', { best: formatMoney(maxDay, cur), avg: formatMoney((s?.total ?? 0) / Math.max(1, data.days.length), cur) })}
                  </Text>
                </Card>
              </>
            ) : null}

            <SectionTitle title={t('reports.topProducts')} />
            <Card style={{ paddingVertical: spacing.sm }}>
              {data && data.top.length === 0 ? (
                <EmptyState icon="bar-chart-outline" title={t('reports.noSales')} />
              ) : (
                data?.top.map((p, i) => (
                  <Row key={p.product_name} style={[styles.topRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}>
                    <View style={styles.rank}>
                      <Text style={styles.rankText}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.md }}>
                      <Text style={type.bodyStrong} numberOfLines={1}>{p.product_name}</Text>
                      <Text style={type.caption}>{t('reports.sold', { n: p.quantity })}</Text>
                    </View>
                    <Text style={type.bodyStrong}>{formatMoney(p.revenue, '')}</Text>
                  </Row>
                ))
              )}
            </Card>
            <Button label={t('reports.viewAll')} variant="outline" icon="receipt-outline" size="md" onPress={() => navigation.navigate('SalesHistory')} style={{ marginTop: spacing.lg }} />
          </>
        ) : (
          <>
            <Card style={{ marginTop: spacing.lg, backgroundColor: colors.warningSoft }}>
              <Text style={[type.label, { color: colors.credit }]}>{t('reports.totalOutstanding')}</Text>
              <Text style={[styles.big, { color: colors.ink }]}>{formatMoney(totalOwed, cur)}</Text>
              <Text style={type.caption}>{t('reports.customersOwe', { count: data?.debtors.length ?? 0 })}</Text>
            </Card>
            {data && data.debtors.length > 0 ? (
              <Button label={t('reports.sharePdf')} icon="share-outline" variant="outline" size="md" onPress={shareDebtors} style={{ marginTop: spacing.md }} />
            ) : null}
            <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
              {data && data.debtors.length === 0 ? (
                <EmptyState icon="happy-outline" title={t('reports.noDebts')} message={t('reports.noDebtsText')} />
              ) : (
                data?.debtors.map((c) => (
                  <Pressable key={c.id} onPress={() => navigation.navigate('CustomerDetail', { customerId: c.id })} style={styles.debtor}>
                    <Avatar name={c.name} size={40} color={colors.credit} soft={colors.warningSoft} />
                    <View style={{ flex: 1, marginLeft: spacing.md }}>
                      <Text style={type.bodyStrong}>{c.name}</Text>
                      <Text style={type.caption}>{c.phone ? formatPhone(c.phone) : t('common.noPhone')}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[type.bodyStrong, { color: colors.credit }]}>{formatMoney(c.current_debt, cur)}</Text>
                      {c.current_debt >= c.credit_ceiling ? <Text style={[type.caption, { color: colors.danger }]}>{t('reports.atLimit')}</Text> : null}
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  period: { justifyContent: 'space-between', marginVertical: spacing.lg },
  big: { fontSize: 30, fontWeight: '800', color: colors.white, marginTop: 4, letterSpacing: -0.5 },
  heroCaption: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600' },
  heroValue: { color: colors.white, fontSize: 16, fontWeight: '800', marginTop: 2 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 140, gap: 3 },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '100%', backgroundColor: colors.primary, borderRadius: 3, minHeight: 3 },
  barLabel: { fontSize: 9, color: colors.muted, marginTop: 4 },
  topRow: { paddingVertical: spacing.md },
  rank: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  rankText: { color: colors.primary, fontWeight: '800' },
  debtor: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md },
});
