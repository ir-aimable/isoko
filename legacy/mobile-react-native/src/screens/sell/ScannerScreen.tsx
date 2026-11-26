import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Button, EmptyState } from '../../components/ui';
import { findProductByBarcode } from '../../db/repo';
import { useCart } from '../../state/cart';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import { emitScan } from '../../state/scanBus';
import { formatMoney } from '../../logic/money';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing } from '../../theme';

// FR-04: scan product barcodes with the phone camera.
export default function ScannerScreen({ navigation, route }: RootScreen<'Scanner'>) {
  const { mode } = route.params;
  const { merchant, isAdmin } = useSession();
  const { t } = useI18n();
  const cart = useCart();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const lastScan = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const onScanned = async ({ data }: { data: string }) => {
    const now = Date.now();
    // The camera fires many times per second; ignore repeats of the same code.
    if (data === lastScan.current.code && now - lastScan.current.at < 2000) return;
    lastScan.current = { code: data, at: now };

    if (mode === 'capture') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      emitScan(data);
      navigation.goBack();
      return;
    }

    const product = await findProductByBarcode(data);
    if (!product) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setUnknownCode(data);
      setMessage({ text: t('scanner.notFound', { code: data }), ok: false });
      return;
    }
    const res = cart.add(product);
    void Haptics.notificationAsync(res.ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error);
    setUnknownCode(null);
    setMessage(
      res.ok
        ? { text: t('scanner.added', { name: product.name, price: formatMoney(product.price, merchant?.currency) }), ok: true }
        : { text: res.reason ?? t('sell.cannotAdd'), ok: false },
    );
  };

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', padding: spacing.xl }}>
        <EmptyState
          icon="camera-outline"
          title={t('scanner.permissionTitle')}
          message={t('scanner.permissionText')}
          action={
            <View style={{ gap: spacing.md }}>
              <Button label={t('scanner.allow')} icon="camera" onPress={() => void requestPermission()} />
              <Button label={t('common.cancel')} variant="ghost" onPress={() => navigation.goBack()} />
            </View>
          }
        />
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'] }}
        onBarcodeScanned={onScanned}
      />
      <SafeAreaView style={styles.overlay}>
        <View style={styles.topBar}>
          <Pressable onPress={() => navigation.goBack()} style={styles.roundBtn} accessibilityLabel={t('scanner.close')}>
            <Ionicons name="close" size={26} color={colors.white} />
          </Pressable>
          <Text style={styles.title}>{mode === 'sell' ? t('scanner.titleSell') : t('scanner.titleCapture')}</Text>
          <Pressable onPress={() => setTorch((on) => !on)} style={styles.roundBtn} accessibilityLabel={t('scanner.torch')}>
            <Ionicons name={torch ? 'flash' : 'flash-outline'} size={22} color={colors.white} />
          </Pressable>
        </View>

        <View style={styles.frame}>
          <View style={[styles.corner, { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 }]} />
          <View style={[styles.corner, { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 }]} />
          <View style={[styles.corner, { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 }]} />
          <View style={[styles.corner, { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 }]} />
        </View>

        <View style={styles.bottom}>
          {message ? (
            <View style={[styles.msg, { backgroundColor: message.ok ? colors.success : colors.danger }]}>
              <Ionicons name={message.ok ? 'checkmark-circle' : 'alert-circle'} size={20} color={colors.white} />
              <Text style={styles.msgText}>{message.text}</Text>
            </View>
          ) : (
            <Text style={styles.hint}>{t('scanner.hint')}</Text>
          )}
          {mode === 'sell' && unknownCode && isAdmin ? (
            <Button
              label={t('scanner.addNew')}
              icon="add"
              variant="secondary"
              size="md"
              onPress={() => navigation.replace('ProductForm', { barcode: unknownCode })}
              style={{ marginTop: spacing.md }}
            />
          ) : null}
          {mode === 'sell' && cart.totals.itemCount > 0 ? (
            <Button
              label={t('scanner.done', { items: t('sale.items', { count: cart.totals.itemCount }), total: formatMoney(cart.totals.total, merchant?.currency) })}
              onPress={() => navigation.goBack()}
              style={{ marginTop: spacing.md }}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.white, fontSize: 16, fontWeight: '700' },
  frame: { alignSelf: 'center', width: 270, height: 180 },
  corner: { position: 'absolute', width: 36, height: 36, borderColor: colors.white, borderRadius: 6 },
  bottom: { padding: spacing.lg, paddingBottom: spacing.xl },
  hint: { color: colors.white, textAlign: 'center', fontSize: 15, opacity: 0.9 },
  msg: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: spacing.md, borderRadius: radius.md },
  msgText: { color: colors.white, fontWeight: '700', flex: 1 },
});
