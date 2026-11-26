import React from 'react';
import { View } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../state/session';
import { useI18n } from '../i18n';
import { useCart } from '../state/cart';
import type { RootStackParamList, TabParamList } from './types';
import { colors, fonts } from '../theme';

import WelcomeScreen from '../screens/onboarding/WelcomeScreen';
import RegisterShopScreen from '../screens/onboarding/RegisterShopScreen';
import RestoreShopScreen from '../screens/onboarding/RestoreShopScreen';
import LockScreen from '../screens/LockScreen';
import ForgotPinScreen from '../screens/ForgotPinScreen';
import HomeScreen from '../screens/HomeScreen';
import SellScreen from '../screens/sell/SellScreen';
import CheckoutScreen from '../screens/sell/CheckoutScreen';
import ReceiptScreen from '../screens/sell/ReceiptScreen';
import ScannerScreen from '../screens/sell/ScannerScreen';
import ProductsScreen from '../screens/products/ProductsScreen';
import ProductFormScreen from '../screens/products/ProductFormScreen';
import CustomersScreen from '../screens/customers/CustomersScreen';
import CustomerDetailScreen from '../screens/customers/CustomerDetailScreen';
import CustomerFormScreen from '../screens/customers/CustomerFormScreen';
import RepaymentScreen from '../screens/customers/RepaymentScreen';
import ReportsScreen from '../screens/ReportsScreen';
import SalesHistoryScreen from '../screens/SalesHistoryScreen';
import SettingsScreen from '../screens/settings/SettingsScreen';
import StaffFormScreen from '../screens/settings/StaffFormScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const TAB_ICONS: Record<keyof TabParamList, [React.ComponentProps<typeof Ionicons>['name'], React.ComponentProps<typeof Ionicons>['name']]> = {
  Home: ['home', 'home-outline'],
  Sell: ['cart', 'cart-outline'],
  Customers: ['people', 'people-outline'],
  Products: ['cube', 'cube-outline'],
  Reports: ['bar-chart', 'bar-chart-outline'],
};

function Tabs() {
  const { isAdmin } = useSession();
  const { t } = useI18n();
  const cart = useCart();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      backBehavior="history"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontFamily: fonts.semibold },
        tabBarStyle: {
          height: 62 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        },
        tabBarIcon: ({ focused, color }) => (
          <Ionicons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={24} color={color} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('tabs.home') }} />
      <Tab.Screen
        name="Sell"
        component={SellScreen}
        options={{
          title: t('tabs.sell'),
          tabBarBadge: cart.totals.itemCount || undefined,
          tabBarBadgeStyle: { backgroundColor: colors.primary, fontFamily: fonts.bold, fontSize: 11 },
        }}
      />
      <Tab.Screen name="Customers" component={CustomersScreen} options={{ title: t('tabs.customers') }} />
      <Tab.Screen name="Products" component={ProductsScreen} options={{ title: t('tabs.products') }} />
      {/* Reports are for the merchant admin only */}
      {isAdmin ? <Tab.Screen name="Reports" component={ReportsScreen} options={{ title: t('tabs.reports') }} /> : null}
    </Tab.Navigator>
  );
}

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.background, primary: colors.primary },
};

export default function RootNavigator() {
  const { phase, isAdmin } = useSession();

  // While starting up, the AppLoader (see App.tsx) covers this plain brand-green view.
  if (phase === 'loading') return <View style={{ flex: 1, backgroundColor: colors.primary }} />;

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
        {phase === 'onboarding' ? (
          <>
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen name="RegisterShop" component={RegisterShopScreen} />
            <Stack.Screen name="RestoreShop" component={RestoreShopScreen} />
          </>
        ) : phase === 'locked' ? (
          <>
            <Stack.Screen name="Lock" component={LockScreen} options={{ animation: 'fade' }} />
            <Stack.Screen name="ForgotPin" component={ForgotPinScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="Checkout" component={CheckoutScreen} />
            <Stack.Screen name="Receipt" component={ReceiptScreen} />
            <Stack.Screen name="Scanner" component={ScannerScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="CustomerDetail" component={CustomerDetailScreen} />
            <Stack.Screen name="Repayment" component={RepaymentScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen name="SalesHistory" component={SalesHistoryScreen} />
            {/* Admin-only screens: attendants cannot reach them at all */}
            {isAdmin ? (
              <>
                <Stack.Screen name="ProductForm" component={ProductFormScreen} />
                <Stack.Screen name="CustomerForm" component={CustomerFormScreen} />
                <Stack.Screen name="Settings" component={SettingsScreen} />
                <Stack.Screen name="StaffForm" component={StaffFormScreen} />
              </>
            ) : null}
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
