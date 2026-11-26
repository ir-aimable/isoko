import React, { useEffect, useState } from 'react';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Card, Divider, Header, KeyValue, Row } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { getSale } from '../../db/repo';
import type { SaleItem, SaleWithMeta } from '../../db/types';
import { formatDateTime } from '../../logic/dates';
import { formatMoney } from '../../logic/money';
import { receiptHtml, receiptText } from '../../logic/receipt';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { formatPhone } from '../../logic/phone';
import type { RootScreen } from '../../navigation/types';
import { colors, paymentMeta, radius, spacing, type } from '../../theme';

export default function ReceiptScreen({ navigation, route }: RootScreen<'Receipt'>) {
  const { saleId, justSold, lowStock } = route.params;
  const { merchant } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [data, setData] = useState<{ sale: SaleWithMeta; items: SaleItem[] } | null>(null);
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);

  useEffect(() => {
    void getSale(saleId).then(setData);
  }, [saleId]);

  if (!data || !merchant) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  const { sale, items } = data;
  const meta = paymentMeta[sale.payment_method];
  const cur = merchant.currency;

  const print = async () => {
    setBusy('print');
    try {
      await Print.printAsync({ html: receiptHtml(merchant, sale, items) });
    } catch {
      toast(t('receiptScreen.printCancelled'), 'info');
    } finally {
      setBusy(null);
    }
  };

  const sharePdf = async () => {
    setBusy('pdf');
    try {
      const { uri } = await Print.printToFileAsync({ html: receiptHtml(merchant, sale, items), width: 380 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Receipt ${sale.receipt_no}`, UTI: 'com.adobe.pdf' });
      } else {
        toast(t('receiptScreen.shareUnavailable'), 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  const shareText = () => Share.share({ message: receiptText(merchant, sale, items) });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'bottom']}>
      <Header title={justSold ? t('receiptScreen.saleComplete') : t('receipt.receipt')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingTop: 0, paddingBottom: 30 }}>
        {justSold ? (
          <View style={styles.success}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={36} color={colors.white} />
            </View>
            <Text style={[type.display, { marginTop: spacing.md }]}>{formatMoney(sale.total, cur)}</Text>
            <Text style={type.caption}>
              {t('receipt.paidBy', { method: t(`payment.${sale.payment_method}`) })}
              {sale.customer_name ? ` · ${sale.customer_name}` : ''}
            </Text>
          </View>
        ) : null}

        {lowStock && lowStock.length > 0 ? (
          <View style={styles.warn} accessibilityRole="alert">
            <Ionicons name="warning" size={22} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={[type.bodyStrong, { color: colors.warning }]}>{t('home.lowStock')}</Text>
              {lowStock.map((p) => (
                <Text key={p.name} style={[type.body, { color: colors.inkSoft }]}>
                  {p.name}: {p.stock_qty <= 0 ? t('stock.out') : t('stock.left', { count: p.stock_qty })}
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        <Card style={styles.receipt}>
          <Text style={[type.heading, { textAlign: 'center' }]}>{merchant.shop_name}</Text>
          <Text style={[type.caption, { textAlign: 'center' }]}>
            {merchant.location ?? t('receipt.defaultLocation')} · {formatPhone(merchant.phone)}
          </Text>
          <View style={styles.dash} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={type.caption}>{t('receipt.receipt')}</Text>
            <Text style={type.bodyStrong}>{sale.receipt_no}</Text>
          </Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={type.caption}>{t('receipt.date')}</Text>
            <Text style={type.body}>{formatDateTime(sale.created_at)}</Text>
          </Row>
          {sale.user_name ? (
            <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
              <Text style={type.caption}>{t('receipt.servedBy')}</Text>
              <Text style={type.body}>{sale.user_name}</Text>
            </Row>
          ) : null}
          <View style={styles.dash} />
          {items.map((i) => (
            <Row key={i.id} style={{ paddingVertical: 6, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Text style={type.body}>{i.product_name}</Text>
                <Text style={type.caption}>
                  {i.quantity} × {formatMoney(i.unit_price, '')}
                </Text>
              </View>
              <Text style={type.bodyStrong}>{formatMoney(i.line_total, '')}</Text>
            </Row>
          ))}
          <View style={styles.dash} />
          <KeyValue label={t('receipt.subtotal')} value={formatMoney(sale.subtotal, cur)} />
          <KeyValue label={t('receipt.tax')} value={formatMoney(sale.tax, cur)} />
          <Divider style={{ marginVertical: 6 }} />
          <KeyValue label={t('receipt.total')} value={formatMoney(sale.total, cur)} strong />
          <View style={[styles.methodPill, { backgroundColor: meta.soft }]}>
            <Ionicons name={meta.icon} size={14} color={meta.color} />
            <Text style={{ color: meta.color, fontWeight: '700', marginLeft: 6 }}>{t(`payment.${sale.payment_method}`)}</Text>
          </View>
        </Card>

        <Row style={{ gap: spacing.sm, marginTop: spacing.lg }}>
          <Button label="WhatsApp" icon="chatbubble-ellipses-outline" variant="outline" size="md" onPress={shareText} style={{ flex: 1 }} />
          <Button label="PDF" icon="document-outline" variant="outline" size="md" onPress={sharePdf} loading={busy === 'pdf'} style={{ flex: 0.8 }} />
          <Button label={t('receiptScreen.print')} icon="print-outline" variant="outline" size="md" onPress={print} loading={busy === 'print'} style={{ flex: 0.8 }} />
        </Row>
      </ScrollView>

      {justSold ? (
        <View style={{ padding: spacing.lg, paddingTop: 0 }}>
          <Button label={t('home.newSale')} icon="add-circle-outline" onPress={() => navigation.popTo('Tabs', { screen: 'Sell' })} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  success: { alignItems: 'center', paddingVertical: spacing.lg },
  successIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  warn: { flexDirection: 'row', gap: spacing.md, backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  receipt: { paddingVertical: spacing.xl },
  dash: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.border, marginVertical: spacing.md },
  methodPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, marginTop: spacing.md },
});
