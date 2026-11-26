import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';

export type TabParamList = {
  Home: undefined;
  Sell: undefined;
  Customers: undefined;
  Products: undefined;
  Reports: undefined;
};

export type RootStackParamList = {
  // onboarding
  Welcome: undefined;
  RegisterShop: undefined;
  RestoreShop: undefined;
  // locked
  Lock: undefined;
  ForgotPin: { userId: string };
  // main
  Tabs: NavigatorScreenParams<TabParamList>;
  Checkout: undefined;
  Receipt: { saleId: string; justSold?: boolean; lowStock?: { name: string; stock_qty: number }[] };
  Scanner: { mode: 'sell' | 'capture' };
  ProductForm: { productId?: string; barcode?: string };
  CustomerForm: { customerId?: string };
  CustomerDetail: { customerId: string };
  Repayment: { customerId: string };
  Settings: undefined;
  StaffForm: { userId?: string };
  SalesHistory: undefined;
};

export type RootScreen<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;

export type TabScreen<T extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, T>,
  NativeStackScreenProps<RootStackParamList>
>;
