const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone } = require('../src/phone');
const cases = require('../../shared/phone_cases.json');

test('valid spellings normalise to E.164', () => {
  for (const [input, expected] of cases.valid) assert.equal(normalizePhone(input), expected, input);
});

test('invalid numbers are refused', () => {
  for (const input of cases.invalid) assert.equal(normalizePhone(input), null, input);
  assert.equal(normalizePhone(null), null);
});
