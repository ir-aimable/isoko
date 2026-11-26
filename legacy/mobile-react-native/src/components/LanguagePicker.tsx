import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { LANGUAGES, useI18n } from '../i18n';
import { colors, radius, spacing } from '../theme';

/**
 * English · Français · Ikinyarwanda · Kiswahili. Each name is shown in its own
 * language so people can find theirs whatever is currently selected.
 * `dark` = white-on-green style for the Welcome screen.
 */
export function LanguagePicker({ dark }: { dark?: boolean }) {
  const { lang, setLang, t } = useI18n();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('language.choose')}>
      <View style={styles.grid}>
        {LANGUAGES.map((l) => {
          const active = l.code === lang;
          return (
            <Pressable
              key={l.code}
              onPress={() => void setLang(l.code)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              style={({ pressed }) => [
                styles.chip,
                dark ? styles.chipDark : styles.chipLight,
                active && (dark ? styles.activeDark : styles.activeLight),
                pressed && { opacity: 0.85 },
              ]}
            >
              {active ? (
                <Ionicons name="checkmark-circle" size={18} color={dark ? colors.primary : colors.white} />
              ) : (
                <Ionicons name="ellipse-outline" size={18} color={dark ? 'rgba(255,255,255,0.7)' : colors.muted} />
              )}
              <Text
                style={[
                  styles.label,
                  { color: dark ? colors.white : colors.ink },
                  active && { color: dark ? colors.primary : colors.white },
                ]}
              >
                {l.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  chipDark: { backgroundColor: 'rgba(255,255,255,0.10)', borderColor: 'rgba(255,255,255,0.25)' },
  chipLight: { backgroundColor: colors.surface, borderColor: colors.border },
  activeDark: { backgroundColor: colors.white, borderColor: colors.white },
  activeLight: { backgroundColor: colors.primary, borderColor: colors.primary },
  label: { fontSize: 15, fontWeight: '700' },
});
