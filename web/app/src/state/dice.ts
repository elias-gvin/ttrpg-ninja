// Dice are rolled with @dice-roller/rpg-dice-roller (MIT): standard notation with
// keep/drop, exploding dice, Fudge dice and arithmetic, and it reports every die
// (PRD §7.7). Why a library: dice notation has many edge cases and this one is widely
// used and maintained.
//
// It loads on demand on whichever page makes the roll. A load that failed (the GM's network
// was down for a moment) is not kept: the next roll tries again (2026-12-19, bug B4).

export interface Rolled { expr: string; detail: string; total: number }
/** The longest roll a chat line carries: what was rolled, and every die of the result. */
export const MAX_ROLL = 120;
export const MAX_ROLL_DETAIL = 4000;

type Lib = typeof import('@dice-roller/rpg-dice-roller');
let lib: Promise<Lib> | null = null;
let load: () => Promise<Lib> = () => import('@dice-roller/rpg-dice-roller');

/** Tests only: load the library another way (and forget any load so far). */
export function setDiceLoader(fn: () => Promise<Lib>): void {
  load = fn;
  lib = null;
}

/** The text a roller is told when the dice library could not be loaded. */
export const NOT_LOADED = 'This roll could not be made: the dice could not be loaded on this device. Try the roll again.';

/** Rolls the expression; throws an Error with a short, readable message when it cannot. */
export async function roll(expr: string): Promise<Rolled> {
  const loading = (lib ??= load());
  let DiceRoll: Lib['DiceRoll'];
  try {
    ({ DiceRoll } = await loading);
  } catch {
    // Forget the failed load, so the next roll loads it again.
    if (lib === loading) lib = null;
    throw new Error(NOT_LOADED);
  }
  let r: InstanceType<Lib['DiceRoll']>;
  try {
    r = new DiceRoll(expr);
  } catch (e) {
    const range = e instanceof RangeError;
    throw new Error(range
      ? `Could not roll "${expr}": too many dice or sides.`
      : `Could not read "${expr}". Examples: 2d6+1, d20, 4d6kh3, 4dF.`);
  }
  // output is "2d6+1: [3, 6]+1 = 10"
  const out = r.output;
  const detail = out.slice(out.indexOf(': ') + 2, out.lastIndexOf(' = '));
  // A chat line this long is refused by every page that receives it, with the lines sent along.
  if (r.notation.length > MAX_ROLL || detail.length > MAX_ROLL_DETAIL) {
    throw new Error(`"${expr}" has too many dice to show every one. Roll fewer at a time.`);
  }
  return { expr: r.notation, detail, total: r.total };
}
