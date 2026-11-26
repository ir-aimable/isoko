// Rwandan Franc has no minor unit in daily use, so amounts are whole numbers.
export function round(amount: number): number {
  return Math.round(amount);
}

export function formatMoney(amount: number, currency = 'RWF'): string {
  const value = round(amount || 0);
  const sign = value < 0 ? '-' : '';
  const digits = Math.abs(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return currency ? `${sign}${currency} ${digits}` : `${sign}${digits}`;
}

export function formatNumber(amount: number): string {
  return round(amount || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function parseAmount(text: string): number {
  const cleaned = text.replace(/[^\d.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}
