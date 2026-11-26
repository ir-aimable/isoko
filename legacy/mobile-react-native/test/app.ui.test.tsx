// Full UI walkthrough: the real App, real navigation, real SQLite, offline.
import React from 'react';
import { Share } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';

(globalThis as { __ONLINE__?: boolean }).__ONLINE__ = false; // the market has no signal today

const press = async (text: string | RegExp) => fireEvent.press(last(await screen.findAllByText(text)));
const pressLabel = async (label: string | RegExp) => fireEvent.press(last(await screen.findAllByLabelText(label)));
const type = async (placeholder: string, value: string, index = 0) =>
  fireEvent.changeText((await screen.findAllByPlaceholderText(placeholder))[index], value);
const enterPin = async (pin: string) => {
  for (const d of pin) await pressLabel(`Digit ${d}`);
};
// Screens underneath stay mounted in the stack; the newest match is the visible one.
function last<T>(items: T[]): T {
  return items[items.length - 1];
}
const settle = () => new Promise((r) => setTimeout(r, 400));

// The recovery code shown on screen (XXXX-XXXX-XXXX).
let recoveryCode = '';
const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
async function readRecoveryCode(): Promise<string> {
  const el = last(await screen.findAllByText(CODE_RE));
  const children = (el as unknown as { props: { children: unknown } }).props.children;
  const text = Array.isArray(children) ? children.join('') : String(children);
  expect(text).toMatch(CODE_RE);
  return text;
}

jest.setTimeout(120000);

test('FR-01 / FR-02: register a shop with a PIN and land on the dashboard', async () => {
  await render(<App />);
  await press('Register my shop');
  await type('e.g. Mama Grace Groceries', 'Mama Grace Groceries');
  await type('Full name', 'Grace Uwase');
  await type('07XX XXX XXX', '0788123456');
  await press('Continue');

  await screen.findByText('Create a 4-digit PIN');
  await enterPin('1111');
  await screen.findByText('That PIN is too easy to guess. Pick another.');
  await settle();
  await enterPin('4821');
  await screen.findByText('Confirm your PIN', {}, { timeout: 5000 });
  await enterPin('4821');

  // FR-15: the recovery code is shown once; the shop opens only after confirming it was saved
  await screen.findByText('Save your recovery code', {}, { timeout: 15000 });
  recoveryCode = await readRecoveryCode();
  expect(screen.getByText('Open my shop')).toBeTruthy();
  await press('Open my shop'); // disabled until confirmed
  expect(screen.queryByText("Today's sales")).toBeNull();
  await press('I have written down my recovery code');
  await press('Open my shop');

  await screen.findByText("Today's sales", {}, { timeout: 15000 });
  expect(screen.getAllByText('Mama Grace Groceries').length).toBeGreaterThan(0);
  expect(screen.getByText('Offline')).toBeTruthy();
  expect(screen.queryByText('Set up a recovery code')).toBeNull(); // already has one
});

test('FR-02: the app opens locked; a wrong PIN is refused', async () => {
  await render(<App />);
  await screen.findByText('Enter PIN for Grace', {}, { timeout: 10000 });
  await enterPin('0000');
  await screen.findByText('Wrong PIN. 4 attempts left.', {}, { timeout: 10000 });
  await settle();
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });
});

test('FR-03 / FR-07: admin adds a product and a credit customer', async () => {
  await render(<App />);
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  await press('Products');
  await pressLabel('Add product');
  await screen.findByText('New product');
  await type('e.g. Rice 5kg', 'Rice 5kg');
  await type('0', '7500', 0); // price
  await type('0', '10', 1); // stock
  await press(/^Add product$/);
  await screen.findByText('10 in stock', {}, { timeout: 5000 });

  await press('Customers');
  await pressLabel('Add customer');
  await screen.findByText('New customer');
  await type('Customer name', 'Jean Bosco');
  await type('e.g. 50000', '10000');
  await press(/^Add customer$/);
  await screen.findByText('Jean Bosco', {}, { timeout: 5000 });
});

test('FR-05 / FR-06 / FR-08 / FR-10 / FR-11: credit over the limit is blocked; within limit it completes', async () => {
  const shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await render(<App />);
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  await press('Sell');
  await pressLabel(/^Rice 5kg, RWF 7,500/);
  await pressLabel(/^Rice 5kg, RWF 7,500/);
  await screen.findByText('RWF 15,000');
  await press('Checkout');

  await screen.findByText('Payment method');
  await press('Credit');
  await screen.findByText('Choose customer');
  await press('Jean Bosco');

  // SRS section 5: 0 + 15,000 > 10,000 -> blocked
  await screen.findByText('Credit limit exceeded', {}, { timeout: 5000 });
  expect(screen.getByText('Checkout blocked')).toBeTruthy();

  await pressLabel('Remove one Rice 5kg');
  await screen.findByText(/Within limit/, {}, { timeout: 5000 });
  await press('Complete sale · RWF 7,500');

  await screen.findByText('Sale complete', {}, { timeout: 10000 });
  expect(screen.getAllByText('RWF 7,500').length).toBeGreaterThan(0);
  await press('WhatsApp');
  expect(shareSpy).toHaveBeenCalledWith({ message: expect.stringContaining('*Total: RWF 7,500*') });
  await press('New sale');
  await screen.findByText('9 in stock', {}, { timeout: 5000 });
});

test('FR-09: record a repayment; the balance drops', async () => {
  await render(<App />);
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  await press('Customers');
  await screen.findByText('RWF 7,500');
  await press('Jean Bosco');
  await press('Record repayment');
  await type('0', '5000');
  await press('Save repayment');
  await screen.findByText('RWF 2,500', {}, { timeout: 5000 });
  expect(screen.getAllByText('Repayment').length).toBeGreaterThan(0);
});

test('FR-14: reports show the day and the debtors', async () => {
  await render(<App />);
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  await press('Reports');
  await screen.findByText('Total sales');
  expect(screen.getAllByText('RWF 7,500').length).toBeGreaterThan(0);
  await press('Debtors');
  await screen.findByText('Total outstanding');
  expect(screen.getAllByText('RWF 2,500').length).toBeGreaterThan(0);
});

test('Roles: an attendant cannot reach admin features', async () => {
  await render(<App />);
  await enterPin('4821');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  // Admin adds an attendant
  await pressLabel('Settings');
  await press('Add attendant');
  await screen.findByText('New attendant');
  await type('e.g. Eric Mugisha', 'Eric Mugisha');
  await press(/^Add attendant$/);
  await screen.findByText('PIN must be 4 digits');
  await type('••••', '3579');
  await press(/^Add attendant$/);
  await screen.findByText('Sales and repayments only', {}, { timeout: 10000 });

  // Lock (from Settings), then the attendant unlocks with their own PIN
  await press('Lock app');
  await press('Eric Mugisha');
  await screen.findByText('Enter PIN for Eric');
  await enterPin('3579');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  // Admin-only features are gone: reports, settings, product and customer editing
  expect(screen.queryByText('Reports')).toBeNull();
  expect(screen.queryAllByLabelText('Settings')).toHaveLength(0);
  await press('Products');
  await screen.findByText('Rice 5kg');
  expect(screen.queryAllByLabelText('Add product')).toHaveLength(0);
  await press('Customers');
  await screen.findByText('Jean Bosco');
  expect(screen.queryAllByLabelText('Add customer')).toHaveLength(0);

  // ...but the attendant can still sell
  await press('Sell');
  await pressLabel(/^Rice 5kg, RWF 7,500/);
  await press('Checkout');
  await press('Complete sale · RWF 7,500');
  await screen.findByText('Sale complete', {}, { timeout: 10000 });
  await waitFor(() => expect(screen.getAllByText(/Served by|Eric Mugisha/).length).toBeGreaterThan(0));
});

test('back arrow appears only when there is a previous page, and goes back', async () => {
  await render(<App />);
  await enterPin('4821'); // Grace (owner) is preselected
  await screen.findByText("Today's sales", {}, { timeout: 15000 });
  expect(screen.queryAllByLabelText('Go back')).toHaveLength(0); // nothing before Home

  await press('Products');
  await screen.findByText('10 in stock', {}, { timeout: 5000 }).catch(() => undefined);
  await waitFor(() => expect(screen.queryAllByLabelText('Go back').length).toBeGreaterThan(0));
  await pressLabel('Go back');
  // Back on Home with no history left, so the arrow is gone again.
  await waitFor(() => expect(screen.queryAllByLabelText('Go back')).toHaveLength(0));
});

test('FR-15 Forgot PIN: attendants are sent to the owner; the owner resets with the recovery code', async () => {
  await render(<App />);
  await screen.findByText(/Enter PIN for/, {}, { timeout: 10000 });

  // Attendant
  await press('Eric Mugisha');
  await press('Forgot PIN?');
  await screen.findByText('Ask the shop owner to set a new PIN for you in Settings → Staff.');

  // Owner
  await press('Grace Uwase');
  await press('Forgot PIN?');
  await screen.findByText('Reset the PIN for Grace Uwase');

  // A wrong code is refused (checked on this phone: we're offline and never synced)
  await type('XXXX-XXXX-XXXX', 'aaaa aaaa aaaa');
  expect(screen.getByDisplayValue('AAAA-AAAA-AAAA')).toBeTruthy(); // formatted as you type
  await press('Continue');
  await enterPin('6402');
  await screen.findByText('Confirm your new PIN', {}, { timeout: 5000 });
  await enterPin('6402');
  await screen.findByText("That recovery code isn't right. Check it and try again.", {}, { timeout: 15000 });

  // The real code works
  await type('XXXX-XXXX-XXXX', recoveryCode.toLowerCase());
  await press('Continue');
  await enterPin('6402');
  await screen.findByText('Confirm your new PIN', {}, { timeout: 5000 });
  await enterPin('6402');
  await screen.findByText('Your new PIN is set.', {}, { timeout: 15000 });

  // A brand-new code replaces the used one
  const next = await readRecoveryCode();
  expect(next).not.toBe(recoveryCode);
  await press('I have written down my recovery code');
  await press('Open my shop');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  // Lock: the old PIN no longer opens the app, the new one does
  await pressLabel('Settings');
  await press('Lock app');
  await press('Grace Uwase');
  await enterPin('4821');
  await screen.findByText(/Wrong PIN/, {}, { timeout: 10000 });
  await settle();
  await enterPin('6402');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  // The old code can't be used again
  await pressLabel('Settings');
  await press('Lock app');
  await press('Grace Uwase');
  await press('Forgot PIN?');
  await type('XXXX-XXXX-XXXX', recoveryCode);
  await press('Continue');
  await enterPin('1593');
  await screen.findByText('Confirm your new PIN', {}, { timeout: 5000 });
  await enterPin('1593');
  await screen.findByText("That recovery code isn't right. Check it and try again.", {}, { timeout: 15000 });
  recoveryCode = next;
});

test('Logout: warns about unsaved data, needs the owner PIN, then returns to Welcome', async () => {
  const repo = jest.requireActual('../src/db/repo') as typeof import('../src/db/repo');
  await render(<App />);
  await enterPin('6402');
  await screen.findByText("Today's sales", {}, { timeout: 15000 });

  await pressLabel('Logout');
  await screen.findByText('Log out of this phone?');
  // The shop was only ever used offline, so nothing is in the cloud yet.
  await screen.findByText('Never backed up');

  // An attendant's PIN is not enough
  await type('Owner PIN', '3579');
  await press('Log out anyway');
  await screen.findByText("That isn't the shop owner's PIN.", {}, { timeout: 10000 });
  expect(await repo.getMerchant()).not.toBeNull();

  // Owner PIN logs out and lands on Welcome
  await type('Owner PIN', '6402');
  await press('Log out anyway');
  await screen.findByText('Register my shop', {}, { timeout: 15000 });
  expect(await repo.getMerchant()).toBeNull();
  expect(await repo.listProducts()).toEqual([]);
  expect(await repo.listUsers()).toEqual([]);
});
