export type Role = 'admin' | 'attendant';
export type PaymentMethod = 'cash' | 'momo' | 'credit';
export type RepaymentMethod = 'cash' | 'momo';

export interface Merchant {
  id: string;
  shop_name: string;
  owner_name: string;
  phone: string;
  location: string | null;
  tax_rate: number;
  low_stock_threshold: number;
  currency: string;
  /** bcrypt hash of the owner's recovery code; null if none has been created yet. */
  recovery_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface User {
  id: string;
  name: string;
  role: Role;
  pin_hash: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  price: number;
  stock_qty: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  credit_ceiling: number;
  opening_balance: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface CustomerWithDebt extends Customer {
  current_debt: number;
}

export interface Sale {
  id: string;
  user_id: string | null;
  customer_id: string | null;
  receipt_no: string;
  subtotal: number;
  tax: number;
  total: number;
  payment_method: PaymentMethod;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface SaleWithMeta extends Sale {
  customer_name: string | null;
  user_name: string | null;
  item_count: number;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface Repayment {
  id: string;
  customer_id: string;
  user_id: string | null;
  amount: number;
  method: RepaymentMethod;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type SyncTable = 'merchants' | 'users' | 'products' | 'customers' | 'sales' | 'sale_items' | 'repayments';
