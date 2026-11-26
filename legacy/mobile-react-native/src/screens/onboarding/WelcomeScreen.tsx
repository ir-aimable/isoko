import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/Text';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '../../components/ui';
import { LanguagePicker } from '../../components/LanguagePicker';
import { TKey, useI18n } from '../../i18n';
import type { RootScreen } from '../../navigation/types';
import { colors, radius, spacing } from '../../theme';

const FEATURES: { icon: React.ComponentProps<typeof Ionicons>['name']; title: TKey; text: TKey }[] = [
  { icon: 'cart-outline', title: 'welcome.feature1Title', text: 'welcome.feature1Text' },
  { icon: 'people-outline', title: 'welcome.feature2Title', text: 'welcome.feature2Text' },
  { icon: 'cloud-offline-outline', title: 'welcome.feature3Title', text: 'welcome.feature3Text' },
];

export default function WelcomeScreen({ navigation }: RootScreen<'Welcome'>) {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <View style={styles.hero}>
          <View style={styles.logo}>
            <Ionicons name="storefront" size={36} color={colors.white} />
          </View>
          <Text style={styles.brand}>{t('app.name')}</Text>
          <Text style={styles.tagline}>{t('app.tagline')}</Text>

          {/* Pick a language first; everything below changes straight away. */}
          <View style={styles.language}>
            <View style={styles.languageTitle}>
              <Ionicons name="language" size={18} color={colors.white} />
              <Text style={styles.languageText}>{t('language.choose')}</Text>
            </View>
            <LanguagePicker dark />
          </View>
        </View>

        <View style={styles.sheet}>
          {FEATURES.map((f) => (
            <View key={f.title} style={styles.feature}>
              <View style={styles.featureIcon}>
                <Ionicons name={f.icon} size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{t(f.title)}</Text>
                <Text style={styles.featureText}>{t(f.text)}</Text>
              </View>
            </View>
          ))}

          <View style={{ marginTop: 'auto', gap: spacing.md }}>
            <Button label={t('welcome.register')} icon="add-circle-outline" onPress={() => navigation.navigate('RegisterShop')} />
            <Button
              label={t('welcome.haveAccount')}
              variant="outline"
              icon="cloud-download-outline"
              onPress={() => navigation.navigate('RestoreShop')}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primary },
  hero: { alignItems: 'center', paddingTop: spacing.xl, paddingBottom: spacing.xl, paddingHorizontal: spacing.xl },
  logo: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  brand: { fontSize: 32, fontWeight: '800', color: colors.white, letterSpacing: -0.5 },
  tagline: { fontSize: 15, color: 'rgba(255,255,255,0.85)', textAlign: 'center', marginTop: spacing.xs, lineHeight: 21 },
  language: { alignSelf: 'stretch', marginTop: spacing.xl },
  languageTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.sm },
  languageText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  sheet: {
    flex: 1,
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xl * 1.2,
    borderTopRightRadius: radius.xl * 1.2,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  feature: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginBottom: spacing.lg },
  featureIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  featureTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  featureText: { fontSize: 14, color: colors.muted, marginTop: 2, lineHeight: 19 },
});
