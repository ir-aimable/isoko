import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Field, Header, Row, Screen } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { deleteProduct, getProduct, saveProduct } from '../../db/repo';
import { setScanHandler } from '../../state/scanBus';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing, type } from '../../theme';

// FR-03: add, edit and delete products.
export default function ProductFormScreen({ navigation, route }: RootScreen<'ProductForm'>) {
  const { productId, barcode: scannedBarcode } = route.params ?? {};
  const { merchant } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [barcode, setBarcode] = useState(scannedBarcode ?? '');
  const [stock, setStock] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const editing = !!productId;

  useEffect(() => {
    if (!productId) return;
    void getProduct(productId).then((p) => {
      if (!p) return;
      setName(p.name);
      setPrice(String(p.price));
      setBarcode(p.barcode ?? '');
      setStock(String(p.stock_qty));
    });
  }, [productId]);

  useEffect(() => {
    setScanHandler((code) => setBarcode(code));
    return () => setScanHandler(null);
  }, []);

  const adjustStock = (delta: number) => setStock((s) => String(Math.max(0, (Number(s) || 0) + delta)));

  const save = async () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = t('productForm.errName');
    const priceNum = Number(price);
    if (!price || !Number.isFinite(priceNum) || priceNum <= 0) e.price = t('productForm.errPrice');
    const stockNum = Number(stock || 0);
    if (!Number.isInteger(stockNum) || stockNum < 0) e.stock = t('productForm.errStock');
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      await saveProduct({ id: productId, name, price: priceNum, barcode: barcode || null, stock_qty: stockNum });
      toast(editing ? t('productForm.updated') : t('productForm.added'));
      navigation.goBack();
    } catch (err) {
      setErrors({ barcode: (err as Error).message });
      setSaving(false);
    }
  };

  const remove = () => {
    Alert.alert(t('productForm.deleteTitle'), t('productForm.deleteText', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await deleteProduct(productId!);
          toast(t('productForm.deleted'));
          navigation.goBack();
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={editing ? t('productForm.editTitle') : t('productForm.newTitle')} onBack={() => navigation.goBack()} />
        <Field label={t('productForm.name')} icon="pricetag-outline" placeholder={t('productForm.namePlaceholder')} value={name} onChangeText={setName} error={errors.name} autoCapitalize="sentences" />
        <Field
          label={t('productForm.price', { currency: merchant?.currency ?? 'RWF' })}
          icon="cash-outline"
          keyboardType="number-pad"
          placeholder="0"
          value={price}
          onChangeText={(t) => setPrice(t.replace(/[^\d.]/g, ''))}
          error={errors.price}
        />
        <Field
          label={t('productForm.barcode')}
          icon="barcode-outline"
          placeholder={t('productForm.barcodePlaceholder')}
          value={barcode}
          onChangeText={setBarcode}
          error={errors.barcode}
          autoCapitalize="none"
          right={
            <Pressable onPress={() => navigation.navigate('Scanner', { mode: 'capture' })} style={styles.scan} accessibilityLabel={t('sell.scan')}>
              <Ionicons name="scan" size={20} color={colors.white} />
            </Pressable>
          }
        />

        <Text style={[type.label, { marginBottom: spacing.sm }]}>{t('productForm.quantity')}</Text>
        <Card style={{ marginBottom: spacing.xl }}>
          <Row style={{ justifyContent: 'space-between' }}>
            {[-10, -1].map((d) => (
              <Pressable key={d} onPress={() => adjustStock(d)} style={styles.adj}>
                <Text style={styles.adjText}>{d}</Text>
              </Pressable>
            ))}
            <Field
              keyboardType="number-pad"
              value={stock}
              placeholder="0"
              onChangeText={(t) => setStock(t.replace(/\D/g, ''))}
              style={{ marginBottom: 0, width: 90 }}
            />
            {[1, 10].map((d) => (
              <Pressable key={d} onPress={() => adjustStock(d)} style={[styles.adj, { backgroundColor: colors.primarySoft }]}>
                <Text style={[styles.adjText, { color: colors.primaryDark }]}>+{d}</Text>
              </Pressable>
            ))}
          </Row>
          {errors.stock ? <Text style={{ color: colors.danger, marginTop: 8 }}>{errors.stock}</Text> : null}
          <Text style={[type.caption, { marginTop: spacing.md }]}>
            {t('productForm.lowStockNote', { n: merchant?.low_stock_threshold ?? 5 })}
          </Text>
        </Card>

        <Button label={editing ? t('common.save') : t('home.addProduct')} icon="checkmark" onPress={save} loading={saving} />
        {editing ? <Button label={t('productForm.delete')} icon="trash-outline" variant="ghost" onPress={remove} style={{ marginTop: spacing.sm }} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scan: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },
  adj: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  adjText: { fontSize: 16, fontWeight: '800', color: colors.inkSoft },
});
