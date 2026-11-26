import { round } from './money';

export interface CartLine {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  stockQty: number;
}

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  tax: number;
  total: number;
}

// FR-05: subtotal, tax and total are calculated automatically.
export function computeTotals(lines: CartLine[], taxRatePercent: number): CartTotals {
  const subtotal = round(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));
  const tax = round((subtotal * (taxRatePercent || 0)) / 100);
  return {
    itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
    subtotal,
    tax,
    total: subtotal + tax,
  };
}

export function makeReceiptNo(date = new Date()): string {
  const y = String(date.getFullYear()).slice(2);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `R${y}${m}${d}-${rand}`;
}
