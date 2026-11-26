import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useI18n } from '../i18n';
import { colors, spacing } from '../theme';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];

export function PinDots({ length, filled, error, dark }: { length: number; filled: number; error?: boolean; dark?: boolean }) {
  const shake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!error) return;
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -8, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  }, [error, shake]);

  const base = dark ? 'rgba(255,255,255,0.35)' : colors.border;
  const fill = error ? colors.danger : dark ? colors.white : colors.primary;
  return (
    <Animated.View style={[styles.dots, { transform: [{ translateX: shake }] }]}>
      {Array.from({ length }).map((_, i) => (
        <View
          key={i}
          style={[styles.dot, { borderColor: i < filled ? fill : base, backgroundColor: i < filled ? fill : 'transparent' }]}
        />
      ))}
    </Animated.View>
  );
}

export function PinPad({
  onDigit,
  onDelete,
  disabled,
  dark,
}: {
  onDigit: (d: string) => void;
  onDelete: () => void;
  disabled?: boolean;
  dark?: boolean;
}) {
  const { t } = useI18n();
  const fg = dark ? colors.white : colors.ink;
  const keyBg = dark ? 'rgba(255,255,255,0.10)' : colors.surface;
  return (
    <View style={styles.pad}>
      {KEYS.map((k) => {
        if (k === 'bio') return <View key={k} style={styles.key} />;
        const isDel = k === 'del';
        return (
          <Pressable
            key={k}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={isDel ? t('pin.deleteDigit') : t('pin.digit', { d: k })}
            onPress={() => {
              void Haptics.selectionAsync();
              if (isDel) onDelete();
              else onDigit(k);
            }}
            style={({ pressed }) => [
              styles.key,
              !isDel && { backgroundColor: keyBg },
              pressed && { backgroundColor: dark ? 'rgba(255,255,255,0.22)' : colors.primarySoft },
              disabled && { opacity: 0.4 },
            ]}
          >
            {isDel ? (
              <Ionicons name="backspace-outline" size={28} color={fg} />
            ) : (
              <Text style={[styles.keyText, { color: fg }]}>{k}</Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginVertical: spacing.xl },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, paddingHorizontal: spacing.lg },
  key: { width: '30%', aspectRatio: 1.45, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 28, fontWeight: '600' },
});
