import type { Merchant, SaleItem, SaleWithMeta } from '../db/types';
import { formatDateTime } from './dates';
import { formatMoney } from './money';
import { translate as t } from '../i18n';
import { formatPhone } from './phone';

// Poppins for printed / PDF documents. Loads when online; otherwise the
// fallback fonts are used.
export const POPPINS_LINK =
  '<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;800&display=swap" rel="stylesheet"/>';
export const POPPINS_STACK = "'Poppins', Roboto, Helvetica, Arial, sans-serif";

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const paidBy = (sale: SaleWithMeta) => t('receipt.paidBy', { method: t(`payment.${sale.payment_method}`) });

// FR-10: digital receipt that can be printed or shared, in the app's current language.
export function receiptHtml(merchant: Merchant, sale: SaleWithMeta, items: SaleItem[]): string {
  const cur = merchant.currency;
  const rows = items
    .map(
      (i) => `<tr><td>${esc(i.product_name)}<div class="muted">${i.quantity} × ${formatMoney(i.unit_price, '')}</div></td>
              <td class="r">${formatMoney(i.line_total, '')}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  ${POPPINS_LINK}
  <style>
    body { font-family: ${POPPINS_STACK}; color:#0F1B2D; margin:0; padding:24px; }
    .wrap { max-width: 360px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0; text-align:center; }
    .c { text-align:center; } .r { text-align:right; } .muted { color:#7A8699; font-size: 12px; }
    table { width:100%; border-collapse: collapse; margin-top: 12px; }
    td { padding: 8px 0; border-bottom: 1px dashed #D5DAE1; vertical-align: top; font-size: 14px; }
    .tot td { border: none; padding: 4px 0; }
    .grand td { font-size: 18px; font-weight: 800; padding-top: 8px; }
    .pill { display:inline-block; padding: 4px 10px; border-radius: 99px; background:#E3F2EC; color:#08533B; font-weight:700; font-size:12px; }
    hr { border: none; border-top: 1px dashed #D5DAE1; margin: 16px 0; }
  </style></head><body><div class="wrap">
    <h1>${esc(merchant.shop_name)}</h1>
    <div class="c muted">${esc(merchant.location ?? t('receipt.defaultLocation'))} · ${esc(formatPhone(merchant.phone))}</div>
    <hr/>
    <div class="muted">${esc(t('receipt.receipt'))} <b>${esc(sale.receipt_no)}</b></div>
    <div class="muted">${formatDateTime(sale.created_at)}${sale.user_name ? ` · ${esc(t('receipt.servedBy'))} ${esc(sale.user_name)}` : ''}</div>
    ${sale.customer_name ? `<div class="muted">${esc(t('receipt.customer'))}: <b>${esc(sale.customer_name)}</b></div>` : ''}
    <table>${rows}</table>
    <table class="tot">
      <tr><td>${esc(t('receipt.subtotal'))}</td><td class="r">${formatMoney(sale.subtotal, cur)}</td></tr>
      <tr><td>${esc(t('receipt.tax'))}</td><td class="r">${formatMoney(sale.tax, cur)}</td></tr>
      <tr class="grand"><td>${esc(t('receipt.total'))}</td><td class="r">${formatMoney(sale.total, cur)}</td></tr>
    </table>
    <p class="c"><span class="pill">${esc(paidBy(sale))}</span></p>
    <hr/><p class="c muted">${esc(t('receipt.thanksLong'))}</p>
  </div></body></html>`;
}

export function receiptText(merchant: Merchant, sale: SaleWithMeta, items: SaleItem[]): string {
  const cur = merchant.currency;
  const lines = items.map((i) => `${i.quantity} x ${i.product_name}  ${formatMoney(i.line_total, '')}`);
  return [
    `*${merchant.shop_name}*`,
    `${t('receipt.receipt')} ${sale.receipt_no}`,
    formatDateTime(sale.created_at),
    sale.customer_name ? `${t('receipt.customer')}: ${sale.customer_name}` : null,
    '',
    ...lines,
    '',
    `${t('receipt.subtotal')}: ${formatMoney(sale.subtotal, cur)}`,
    sale.tax ? `${t('receipt.tax')}: ${formatMoney(sale.tax, cur)}` : null,
    `*${t('receipt.total')}: ${formatMoney(sale.total, cur)}*`,
    paidBy(sale),
    '',
    t('receipt.thanksShort'),
  ]
    .filter((l) => l !== null)
    .join('\n');
}
