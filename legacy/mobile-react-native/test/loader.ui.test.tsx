// Start-up loader: shows while the app gets ready, then gets out of the way.
import React from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

(globalThis as { __ONLINE__?: boolean }).__ONLINE__ = false;

// Make the first database open fail, to prove the loader recovers.
let mockFailNextOpen = false;
jest.mock('../src/db/database', () => {
  const actual = jest.requireActual('../src/db/database');
  return {
    ...actual,
    initDatabase: jest.fn(async () => {
      if (mockFailNextOpen) {
        mockFailNextOpen = false;
        throw new Error('Storage is full');
      }
      return actual.initDatabase();
    }),
  };
});

// eslint-disable-next-line import/first
import App from '../App';

const TAGLINE = 'Sales and credit book for Kigali City Market';

test('shows the branded loader first, then fades to the welcome screen', async () => {
  await render(<App />);

  // Loader is on screen straight away with the brand and a status line.
  // (The welcome screen underneath also says "Isoko POS"; the tagline is the loader's own.)
  expect(screen.getAllByText('Isoko POS').length).toBeGreaterThan(0);
  expect(screen.getByText(TAGLINE)).toBeTruthy();
  expect(screen.getByLabelText(/Opening your shop records|Loading shop details|Ready|Starting up/)).toBeTruthy();
  expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalled();

  // Native splash is handed over to the loader.
  await waitFor(() => expect(SplashScreen.hideAsync).toHaveBeenCalled());

  // Stays at least ~1.2 s so it never flickers, then disappears.
  await new Promise((r) => setTimeout(r, 600));
  expect(screen.queryByText(TAGLINE)).toBeTruthy();
  await waitFor(() => expect(screen.queryByText(TAGLINE)).toBeNull(), { timeout: 5000 });
  expect(screen.getByText('Register my shop')).toBeTruthy();
});

test('the Welcome page language picker switches the whole screen and is remembered', async () => {
  const view = await render(<App />);
  await screen.findByText('Register my shop', {}, { timeout: 5000 });
  expect(screen.getByText('Choose your language')).toBeTruthy();

  await fireEvent.press(screen.getByText('Ikinyarwanda'));
  await screen.findByText('Andikisha iduka ryanjye');
  expect(screen.getByText('Hitamo ururimi')).toBeTruthy();
  expect(screen.getByText('Nsanzwe mfite konti')).toBeTruthy();

  await fireEvent.press(screen.getByText('Français'));
  await screen.findByText('Enregistrer ma boutique');
  expect(screen.getByText("J'ai déjà un compte")).toBeTruthy();

  await fireEvent.press(screen.getByText('Kiswahili'));
  await screen.findByText('Sajili duka langu');

  // Closing and reopening the app keeps the choice
  await view.unmount();
  await render(<App />);
  await screen.findByText('Sajili duka langu', {}, { timeout: 5000 });

  // Back to English for the remaining tests
  await fireEvent.press(screen.getByText('English'));
  await screen.findByText('Register my shop');
});

test('if start-up fails, the loader explains it and "Try again" recovers', async () => {
  mockFailNextOpen = true;
  await render(<App />);

  await screen.findByText('The app could not start', {}, { timeout: 5000 });
  expect(screen.getByText('Storage is full')).toBeTruthy();

  await fireEvent.press(screen.getByText('Try again'));
  await waitFor(() => expect(screen.queryByText('The app could not start')).toBeNull(), { timeout: 5000 });
  await screen.findByText('Register my shop', {}, { timeout: 5000 });
});
