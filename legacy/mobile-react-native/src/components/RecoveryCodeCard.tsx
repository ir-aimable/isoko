import React, { useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { Button } from './ui';
import { useI18n } from '../i18n';
import { colors, fonts, radius, spacing, type } from '../theme';

/**
 * Shows a recovery code exactly once. The owner must confirm they saved it
 * before continuing, because the app only keeps a scrambled (hashed) copy.
 */
export function RecoveryCodeCard({
  code,
  shopName,
  title,
  onDone,
  doneLabel,
}: {
  code: string;
  shopName?: string;
  title?: string;
  onDone: () => void;
  doneLabel?: string;
}) {
  const [saved, setSaved] = useState(false);
  const { t } = useI18n();

  const share = () =>
    Share.share({
      message: t('recovery.shareMessage', { shop: shopName ?? '', code }),
    });

  return (
    <View>
      <View style={styles.iconWrap}>
        <Ionicons name="key" size={28} color={colors.primary} />
      </View>
      <Text style={[type.title, { textAlign: 'center' }]}>{title ?? t('recovery.saveTitle')}</Text>
      <Text style={styles.lead}>
        {t('recovery.lead')}
      </Text>

      <View style={styles.codeBox} accessible accessibilityLabel={t('recovery.codeLabel', { spaced: code.split('').join(' ') })} testID="recovery-code">
        <Text style={styles.code} selectable>
          {code}
        </Text>
      </View>

      <Button label={t('recovery.share')} icon="share-outline" variant="outline" size="md" onPress={share} />

      <View style={styles.tips}>
        {[
          t('recovery.tip1'),
          t('recovery.tip2'),
          t('recovery.tip3'),
        ].map((tip) => (
          <View key={tip} style={styles.tipRow}>
            <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
            <Text style={[type.caption, { flex: 1, color: colors.inkSoft }]}>{tip}</Text>
          </View>
        ))}
      </View>

      <Pressable
        onPress={() => setSaved((s) => !s)}
        style={styles.confirm}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: saved }}
      >
        <View style={[styles.box, saved && styles.boxOn]}>{saved ? <Ionicons name="checkmark" size={16} color={colors.white} /> : null}</View>
        <Text style={type.bodyStrong}>{t('recovery.confirm')}</Text>
      </Pressable>

      <Button label={doneLabel ?? t('common.continue')} icon="arrow-forward" onPress={onDone} disabled={!saved} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconWrap: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  lead: { ...type.body, color: colors.inkSoft, textAlign: 'center', marginTop: spacing.sm, lineHeight: 21 },
  codeBox: {
    marginVertical: spacing.xl,
    paddingVertical: spacing.xl,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
  },
  code: { fontFamily: fonts.bold, fontSize: 26, letterSpacing: 2, color: colors.primaryDark },
  tips: { gap: spacing.sm, marginVertical: spacing.lg },
  tipRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  confirm: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, marginBottom: spacing.md },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
