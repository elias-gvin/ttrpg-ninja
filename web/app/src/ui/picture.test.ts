import { expect, it } from 'vitest';
import { sendsOriginal } from './picture';

it('sends a photo re-saved, so the place and time in the file stay on the device', () => {
  expect(sendsOriginal('image/jpeg', 40_000, 90_000, 1200)).toBe(false);
  expect(sendsOriginal('image/webp', 40_000, 90_000, 1200)).toBe(false);
  expect(sendsOriginal('image/png', 40_000, 90_000, 1200)).toBe(true);
  expect(sendsOriginal('image/png', 95_000, 90_000, 1200)).toBe(false);
  expect(sendsOriginal('image/png', 40_000, 90_000, 2400)).toBe(false);
});
