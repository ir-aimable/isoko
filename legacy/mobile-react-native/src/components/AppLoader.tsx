import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { useI18n } from '../i18n';
import { colors, fonts, radius, spacing } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const STALL = require('../../assets/splash-icon.png');

const BAR_WIDTH = 180;
const SEGMENT = 64;

/**
 * Branded start-up screen shown while the app gets ready.
 * Same green as the native splash, so the hand-over is seamless.
 */
export function AppLoader({
  status,
  error,
  onRetry,
}: {
  status: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const pulse = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    const slideLoop = Animated.loop(
      Animated.timing(slide, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
    );
    pulseLoop.start();
    slideLoop.start();
    return () => {
      pulseLoop.stop();
      slideLoop.stop();
    };
  }, [enter, pulse, slide]);

  const logoScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
  const haloScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });
  const haloOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] });
  const segmentX = slide.interpolate({ inputRange: [0, 1], outputRange: [-SEGMENT, BAR_WIDTH] });
  const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });

  return (
    <View style={styles.root} accessibilityRole="progressbar" accessibilityLabel={error ? t('loader.failedLabel') : status}>
      <Animated.View style={[styles.center, { opacity: enter, transform: [{ translateY: rise }] }]}>
        <View style={styles.logoWrap}>
          {!error ? (
            <Animated.View style={[styles.halo, { opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />
          ) : null}
          <Animated.View style={[styles.logo, { transform: [{ scale: error ? 1 : logoScale }] }]}>
            {/* Same artwork as the native splash, so the hand-over looks continuous. */}
            <Image source={STALL} style={styles.logoImage} resizeMode="contain" accessibilityIgnoresInvertColors />
          </Animated.View>
        </View>
        <Text style={styles.brand}>{t('app.name')}</Text>
        <Text style={styles.tagline}>{t('loader.tagline')}</Text>
      </Animated.View>

      <View style={styles.bottom}>
        {error ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Ionicons name="alert-circle" size={22} color={colors.white} />
            <Text style={styles.errorTitle}>{t('loader.failedTitle')}</Text>
            <Text style={styles.errorText}>{error}</Text>
            {onRetry ? (
              <Pressable onPress={onRetry} style={({ pressed }) => [styles.retry, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                <Ionicons name="refresh" size={18} color={colors.primaryDark} />
                <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
            <View style={styles.track}>
              <Animated.View style={[styles.segment, { transform: [{ translateX: segmentX }] }]} />
            </View>
            <Text style={styles.status}>{status}</Text>
          </>
        )}
        <View style={styles.footer}>
          <Ionicons name="cloud-offline-outline" size={14} color="rgba(255,255,255,0.6)" />
          <Text style={styles.footerText}>{t('loader.footer')}</Text>
        </View>
      </View>
    </View>
  );
}

/**
 * Keeps the loader on screen until `ready`, for at least `minimumMs` so it
 * never just flickers, then fades it out and unmounts it.
 */
export function useLoaderVisibility(ready: boolean, minimumMs = 1200) {
  const [minElapsed, setMinElapsed] = useState(false);
  const [mounted, setMounted] = useState(true);
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const t = setTimeout(() => setMinElapsed(true), minimumMs);
    return () => clearTimeout(t);
  }, [minimumMs]);

  useEffect(() => {
    if (!ready || !minElapsed) return;
    Animated.timing(opacity, { toValue: 0, duration: 350, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(
      () => setMounted(false),
    );
  }, [ready, minElapsed, opacity]);

  return { mounted, opacity };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'space-between' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl },
  logoWrap: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl },
  halo: { position: 'absolute', width: 96, height: 96, borderRadius: 30, backgroundColor: colors.white },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImage: { width: 64, height: 64 },
  brand: { fontFamily: fonts.extrabold, fontSize: 34, color: colors.white, letterSpacing: -0.5 },
  tagline: { fontFamily: fonts.regular, fontSize: 15, color: 'rgba(255,255,255,0.8)', marginTop: spacing.xs, textAlign: 'center' },
  bottom: { alignItems: 'center', paddingBottom: spacing.xxl, paddingHorizontal: spacing.xl, alignSelf: 'stretch' },
  track: {
    width: BAR_WIDTH,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  segment: { width: SEGMENT, height: 4, borderRadius: 2, backgroundColor: colors.white },
  status: { fontFamily: fonts.medium, fontSize: 14, color: 'rgba(255,255,255,0.85)', marginTop: spacing.md },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xl },
  footerText: { fontFamily: fonts.regular, fontSize: 12, color: 'rgba(255,255,255,0.6)' },
  errorBox: {
    alignSelf: 'stretch',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.18)',
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: 6,
  },
  errorTitle: { fontFamily: fonts.bold, fontSize: 16, color: colors.white },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: 'rgba(255,255,255,0.85)', textAlign: 'center' },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    height: 42,
    marginTop: spacing.sm,
  },
  retryText: { fontFamily: fonts.bold, fontSize: 15, color: colors.primaryDark },
});
