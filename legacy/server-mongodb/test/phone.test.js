// Phone number spelling rules (no database needed).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, phoneVariants } = require('../src/phone');

test('every common spelling of a Rwandan number becomes +250…', () => {
  for (const s of ['0790728121', '079 072 8121', '790728121', '250790728121', '+250790728121', '+25079 072 8121', '+250 79 072 8121', '00250790728121', '079-072-8121', '(079) 072 8121']) {
    assert.equal(normalizePhone(s), '+250790728121', s);
  }
  assert.equal(normalizePhone('0252123456'), '+250252123456'); // landline
});

test('numbers from other countries need + or 00 and are kept as they are', () => {
  assert.equal(normalizePhone('+256 772 123456'), '+256772123456');
  assert.equal(normalizePhone('00254712345678'), '+254712345678');
});

test('things that are not phone numbers are refused', () => {
  for (const s of ['', '12345', '0890728121', '07907281', '079072812199', 'abc0790728121', '+250 79 072 812', '+2501790728121', null, undefined, 790728121]) {
    assert.equal(normalizePhone(s), null, String(s));
  }
});

test('older spellings are matched when looking up a shop', () => {
  assert.deepEqual(phoneVariants('+250790728121').sort(), ['+250790728121', '0790728121', '00250790728121', '250790728121', '790728121'].sort());
  assert.deepEqual(phoneVariants('+256772123456'), ['+256772123456']);
});
