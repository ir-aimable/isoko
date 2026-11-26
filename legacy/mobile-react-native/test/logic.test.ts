import { approveCreditSale, creditUsage } from '../src/logic/credit';
import { computeTotals, makeReceiptNo } from '../src/logic/cart';
import { formatMoney, parseAmount } from '../src/logic/money';
import { addMonths, formatDayLabel, startOfDay, addDays, relativeTime } from '../src/logic/dates';
import { receiptHtml, receiptText } from '../src/logic/receipt';
import { fontFor } from '../src/theme';
import { poppins } from '../src/components/Text';

describe('SRS 5 credit rule: approveCreditSale', () => {
  const customer = { currentDebt: 30000, creditCeiling: 50000 };

  test('approves when new debt stays within the ceiling', () => {
    const d = approveCreditSale(customer, 15000);
    expect(d).toMatchObject({ approved: true, newDebt: 45000, available: 20000, message: null });
  });

  test('approves when new debt lands exactly on the ceiling', () => {
    expect(approveCreditSale(customer, 20000).approved).toBe(true);
  });

  test('blocks with "Credit limit exceeded" when over the ceiling', () => {
    const d = approveCreditSale(customer, 20001);
    expect(d).toMatchObject({ approved: false, newDebt: 50001, shortBy: 1, message: 'Credit limit exceeded' });
  });

  test('a customer with no credit limit cannot buy on credit', () => {
    expect(approveCreditSale({ currentDebt: 0, creditCeiling: 0 }, 100).approved).toBe(false);
  });

  test('usage bar is clamped between 0 and 1', () => {
    expect(creditUsage(25000, 50000)).toBe(0.5);
    expect(creditUsage(90000, 50000)).toBe(1);
    expect(creditUsage(10, 0)).toBe(1);
    expect(creditUsage(0, 0)).toBe(0);
  });
});

describe('FR-05 cart totals', () => {
  const lines = [
    { productId: 'a', name: 'Rice', unitPrice: 7500, quantity: 2, stockQty: 10 },
    { productId: 'b', name: 'Oil', unitPrice: 3200, quantity: 1, stockQty: 5 },
  ];

  test('subtotal, tax and total with 0% tax', () => {
    expect(computeTotals(lines, 0)).toEqual({ itemCount: 3, subtotal: 18200, tax: 0, total: 18200 });
  });

  test('18% VAT is added on top and rounded to whole francs', () => {
    expect(computeTotals(lines, 18)).toEqual({ itemCount: 3, subtotal: 18200, tax: 3276, total: 21476 });
  });

  test('empty cart totals to zero', () => {
    expect(computeTotals([], 18)).toEqual({ itemCount: 0, subtotal: 0, tax: 0, total: 0 });
  });

  test('receipt numbers carry the date and are unique', () => {
    const d = new Date(2026, 10, 8);
    const nos = new Set(Array.from({ length: 200 }, () => makeReceiptNo(d)));
    expect([...nos][0]).toMatch(/^R261108-[A-Z0-9]{5}$/);
    expect(nos.size).toBe(200);
  });
});

describe('money and dates', () => {
  test('formats Rwandan francs with thousands separators', () => {
    expect(formatMoney(1234567)).toBe('RWF 1,234,567');
    expect(formatMoney(-500)).toBe('-RWF 500');
    expect(formatMoney(999.6, '')).toBe('1,000');
  });

  test('parses typed amounts', () => {
    expect(parseAmount('5,000')).toBe(5000);
    expect(parseAmount('abc')).toBe(0);
  });

  test('day labels and month arithmetic', () => {
    const today = startOfDay(new Date());
    expect(formatDayLabel(today)).toBe('Today');
    expect(formatDayLabel(addDays(today, -1))).toBe('Yesterday');
    expect(addMonths(new Date(2026, 11, 15), 1)).toEqual(new Date(2027, 0, 1));
    expect(relativeTime(null)).toBe('never');
  });
});

describe('FR-10 receipts', () => {
  const merchant = {
    id: 'm', shop_name: 'Mama <Grace> & Sons', owner_name: 'Grace', phone: '0788123456', location: 'Block B',
    tax_rate: 0, low_stock_threshold: 5, currency: 'RWF', recovery_hash: null, created_at: '', updated_at: '',
  };
  const sale = {
    id: 's', user_id: 'u', customer_id: null, receipt_no: 'R261108-ABCDE', subtotal: 15000, tax: 0, total: 15000,
    payment_method: 'cash' as const, created_at: '2026-11-08T10:00:00.000Z', updated_at: '', deleted_at: null,
    customer_name: null, user_name: 'Eric', item_count: 2,
  };
  const items = [{
    id: 'i', sale_id: 's', product_id: 'p', product_name: 'Rice 5kg', unit_price: 7500, quantity: 2,
    line_total: 15000, updated_at: '', deleted_at: null,
  }];

  test('HTML receipt escapes shop names and uses Poppins', () => {
    const html = receiptHtml(merchant, sale, items);
    expect(html).toContain('Mama &lt;Grace&gt; &amp; Sons');
    expect(html).not.toContain('<Grace>');
    expect(html).toContain("'Poppins'");
    expect(html).toContain('RWF 15,000');
  });

  test('text receipt for WhatsApp has items and total', () => {
    const text = receiptText(merchant, sale, items);
    expect(text).toContain('2 x Rice 5kg');
    expect(text).toContain('*Total: RWF 15,000*');
    expect(text).toContain('Paid by Cash');
  });
});

describe('Poppins font mapping', () => {
  test('each weight maps to its own Poppins file', () => {
    expect(fontFor(undefined)).toBe('Poppins_400Regular');
    expect(fontFor('600')).toBe('Poppins_600SemiBold');
    expect(fontFor('700')).toBe('Poppins_700Bold');
    expect(fontFor('800')).toBe('Poppins_800ExtraBold');
    expect(fontFor('bold')).toBe('Poppins_700Bold');
  });

  test('wrapper swaps fontWeight for fontFamily, keeps the rest', () => {
    expect(poppins([{ fontSize: 16, fontWeight: '700' }, { color: 'red' }])).toEqual({
      fontSize: 16, color: 'red', fontFamily: 'Poppins_700Bold',
    });
    expect(poppins({ fontFamily: 'monospace', fontWeight: '700' })).toEqual({ fontFamily: 'monospace', fontWeight: '700' });
  });
});

describe('FR-15 recovery codes', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeRandom = (n: number) => new Uint8Array(require('node:crypto').randomBytes(n));
  const {
    generateRecoveryCode, normalizeRecoveryCode, formatRecoveryCode, isCompleteRecoveryCode, RECOVERY_ALPHABET,
  } = jest.requireActual('../src/logic/recovery') as typeof import('../src/logic/recovery');

  test('codes look like XXXX-XXXX-XXXX and use only unambiguous characters', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRecoveryCode(nodeRandom);
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(code).not.toMatch(/[01ILO]/);
    }
    expect(RECOVERY_ALPHABET).toHaveLength(31);
  });

  test('codes are unique and every character gets used', () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateRecoveryCode(nodeRandom)));
    expect(codes.size).toBe(500);
    const seen = new Set([...codes].join('').replace(/-/g, ''));
    expect(seen.size).toBe(RECOVERY_ALPHABET.length);
  });

  test('typed codes are normalised: case, spaces and dashes do not matter', () => {
    expect(normalizeRecoveryCode('k7qh 9mxp-2wrd')).toBe('K7QH9MXP2WRD');
    expect(formatRecoveryCode('k7qh9mxp2wrd')).toBe('K7QH-9MXP-2WRD');
    expect(isCompleteRecoveryCode('k7qh-9mxp-2wrd')).toBe(true);
    expect(isCompleteRecoveryCode('K7QH-9MXP')).toBe(false);
    // "O" is not in the alphabet, so a code typed with O is rejected rather than guessed at
    expect(isCompleteRecoveryCode('K7QH-9MXP-2WRO')).toBe(false);
  });
});

describe('phone numbers', () => {
  const { normalizePhone, formatPhone } = jest.requireActual('../src/logic/phone') as typeof import('../src/logic/phone');

  test('every common spelling of a Rwandan number is the same number', () => {
    for (const s of ['0790728121', '079 072 8121', '790728121', '250790728121', '+250790728121', '+25079 072 8121', '+250 79 072 8121', '00250790728121', '079-072-8121']) {
      expect([s, normalizePhone(s)]).toEqual([s, '+250790728121']);
    }
  });

  test('other countries need + or 00; non-numbers are refused', () => {
    expect(normalizePhone('+256 772 123456')).toBe('+256772123456');
    for (const s of ['', '12345', '0890728121', '07907281', 'abc', '+250 79 072 812']) expect([s, normalizePhone(s)]).toEqual([s, null]);
  });

  test('numbers are shown the familiar local way', () => {
    expect(formatPhone('+250790728121')).toBe('079 072 8121');
    expect(formatPhone('0790728121')).toBe('079 072 8121');
    expect(formatPhone('+256772123456')).toBe('+256772123456');
    expect(formatPhone(null)).toBe('');
  });
});
