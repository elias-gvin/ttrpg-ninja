import { afterEach, describe, expect, it } from 'vitest';
import { MAX_ROLL_DETAIL, NOT_LOADED, roll, setDiceLoader } from './dice';

const real = () => import('@dice-roller/rpg-dice-roller');

describe('dice loading', () => {
  afterEach(() => setDiceLoader(real));

  it('a failed load is not kept: the roller is told plainly, and the next roll loads again', async () => {
    let calls = 0;
    setDiceLoader(() => (++calls === 1 ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : real()));
    await expect(roll('2d6')).rejects.toThrow(NOT_LOADED);
    const r = await roll('2d6');
    expect(r.total).toBeGreaterThanOrEqual(2);
    expect(r.total).toBeLessThanOrEqual(12);
    await roll('d20');
    expect(calls).toBe(2);
  });

  it('refuses a roll whose every die no chat line can carry', async () => {
    setDiceLoader(real);
    expect((await roll('100d6')).detail.length).toBeLessThanOrEqual(MAX_ROLL_DETAIL);
    await expect(roll('999d1000')).rejects.toThrow('"999d1000" has too many dice to show every one. Roll fewer at a time.');
  });

  it('a roll that cannot be read still says so, not that the dice failed to load', async () => {
    await expect(roll('2x6')).rejects.toThrow(/Could not read/);
  });
});
