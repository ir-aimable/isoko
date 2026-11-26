import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Product } from '../db/types';
import { CartLine, CartTotals, computeTotals } from '../logic/cart';
import { useSession } from './session';
import { translate } from '../i18n';

interface AddResult {
  ok: boolean;
  reason?: string;
}

interface CartValue {
  lines: CartLine[];
  totals: CartTotals;
  add: (p: Product, qty?: number) => AddResult;
  setQuantity: (productId: string, qty: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
  quantityOf: (productId: string) => number;
}

const CartContext = createContext<CartValue | null>(null);

// FR-05: sales cart.
export function CartProvider({ children }: { children: React.ReactNode }) {
  const { merchant } = useSession();
  const [lines, setLines] = useState<CartLine[]>([]);

  // A different shop (or none, after logout) never inherits the old cart.
  useEffect(() => setLines([]), [merchant?.id]);

  const add = useCallback(
    (p: Product, qty = 1): AddResult => {
      const inCart = lines.find((l) => l.productId === p.id)?.quantity ?? 0;
      if (p.stock_qty <= 0) return { ok: false, reason: translate('sell.outOfStock', { name: p.name }) };
      if (inCart + qty > p.stock_qty) return { ok: false, reason: translate('sell.onlyLeft', { count: p.stock_qty, name: p.name }) };
      setLines((prev) => {
        const existing = prev.find((l) => l.productId === p.id);
        if (existing) {
          return prev.map((l) => (l.productId === p.id ? { ...l, quantity: l.quantity + qty, stockQty: p.stock_qty } : l));
        }
        return [...prev, { productId: p.id, name: p.name, unitPrice: p.price, quantity: qty, stockQty: p.stock_qty }];
      });
      return { ok: true };
    },
    [lines],
  );

  const setQuantity = useCallback((productId: string, qty: number) => {
    setLines((prev) =>
      qty <= 0
        ? prev.filter((l) => l.productId !== productId)
        : prev.map((l) => (l.productId === productId ? { ...l, quantity: Math.min(qty, l.stockQty) } : l)),
    );
  }, []);

  const remove = useCallback((productId: string) => {
    setLines((prev) => prev.filter((l) => l.productId !== productId));
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const quantityOf = useCallback(
    (productId: string) => lines.find((l) => l.productId === productId)?.quantity ?? 0,
    [lines],
  );

  const totals = useMemo(() => computeTotals(lines, merchant?.tax_rate ?? 0), [lines, merchant?.tax_rate]);

  const value = useMemo(
    () => ({ lines, totals, add, setQuantity, remove, clear, quantityOf }),
    [lines, totals, add, setQuantity, remove, clear, quantityOf],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
