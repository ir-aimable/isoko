import React, { useCallback, useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
// Per-weight imports bundle only the 5 weights the app uses (not all 18 files).
import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_500Medium } from '@expo-google-fonts/poppins/500Medium';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';
import { I18nProvider, loadLanguage, useI18n } from './src/i18n';
import { SessionProvider, useSession } from './src/state/session';
import { CartProvider } from './src/state/cart';
import { ToastProvider } from './src/components/Toast';
import { AppLoader, useLoaderVisibility } from './src/components/AppLoader';
import RootNavigator from './src/navigation/RootNavigator';
import { colors } from './src/theme';

// Start-up sequence:
//  1. Native splash (brand green + stall) stays up while the fonts and the
//     saved language load, so the first screen is already in the right language.
//  2. The animated loader takes over while the local database opens.
//  3. The loader fades out to the welcome / PIN screen.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  });
  const fontsReady = fontsLoaded || !!fontError; // on a font error, carry on with the system font

  const [languageReady, setLanguageReady] = useState(false);
  useEffect(() => {
    void loadLanguage().finally(() => setLanguageReady(true));
  }, []);

  const ready = fontsReady && languageReady;
  const onRootLayout = useCallback(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null; // the native splash is still covering the screen

  return (
    <View style={styles.root} onLayout={onRootLayout}>
      <I18nProvider>
        <SafeAreaProvider>
          <SessionProvider>
            <CartProvider>
              <ToastProvider>
                <BootGate />
              </ToastProvider>
            </CartProvider>
          </SessionProvider>
        </SafeAreaProvider>
      </I18nProvider>
    </View>
  );
}

/** The app, with the start-up loader on top until the shop data is ready. */
function BootGate() {
  const { phase, bootStatus, bootError, retryBoot } = useSession();
  const { t } = useI18n();
  const { mounted, opacity } = useLoaderVisibility(phase !== 'loading' && !bootError);

  useEffect(() => {
    // Belt and braces: never leave the native splash up behind the loader.
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  return (
    <>
      <StatusBar style={mounted ? 'light' : 'dark'} />
      <RootNavigator />
      {mounted ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents={phase === 'loading' || bootError ? 'auto' : 'none'}>
          <AppLoader status={t(bootStatus)} error={bootError} onRetry={retryBoot} />
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.primary },
});
