// Undo and redo for a note being written (the GM, 2026-12-19: "You have an ability to Ctrl+Z
// (mb a separate button for roll back)"). The browser's own undo is not enough: the editor
// is a React-controlled textarea, and any text the page puts in it (undo itself, text kept
// from a failed save, "Load theirs") clears the browser's undo list. So the steps are kept
// here, over the whole text. Pure, so it is unit-tested.

/** Keys typed closer together than this make one step... */
export const MERGE_MS = 700;
/** ...and no more steps than this are kept (the oldest go first). */
export const MAX_STEPS = 200;
// Keep the former worst-case undo budget when editing a multi-megabyte note.
const MAX_HISTORY_CHARS = 40_000_000;

/**
 * Where two texts differ: the length of the part they start with alike, what was taken
 * out after it, and what was put in.
 */
export function diff(a: string, b: string): { at: number; removed: number; inserted: string } {
  let p = 0;
  const most = Math.min(a.length, b.length);
  while (p < most && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let q = 0;
  while (q < most - p && a.charCodeAt(a.length - 1 - q) === b.charCodeAt(b.length - 1 - q)) q++;
  return { at: p, removed: a.length - p - q, inserted: b.slice(p, b.length - q) };
}

/** Where the caret goes after a step back or forward from `a` to `b`: after what changed. */
export const caretAfter = (a: string, b: string): number => {
  const d = diff(a, b);
  return d.at + d.inserted.length;
};

export class TextHistory {
  private past: string[] = [];
  private future: string[] = [];
  private last = -Infinity;
  /** The step now can take more typing (it ended in a letter typed or taken away, not a space, a paste or an undo). */
  private open = false;

  constructor(private now: string, private readonly mergeMs = MERGE_MS, private readonly cap = MAX_STEPS) {}

  get text(): string {
    return this.now;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /**
   * The person changed the text (at time `at`, ms). Typing one character at a time, with
   * less than mergeMs between keys, adds to the same step up to and including a space or a
   * new line; a paste, a cut or a longer pause starts a new one.
   */
  record(text: string, at: number): void {
    if (text === this.now) return;
    const d = diff(this.now, text);
    const single = (d.removed === 0 && d.inserted.length === 1) || (d.removed === 1 && d.inserted.length === 0);
    const merge = this.open && single && at - this.last < this.mergeMs;
    if (!merge) {
      this.past.push(this.now);
      let chars = 0;
      for (let i = this.past.length - 1; i >= 0; i--) {
        chars += this.past[i].length;
        if (this.past.length - i > this.cap || chars > MAX_HISTORY_CHARS) {
          this.past.splice(0, i + 1);
          break;
        }
      }
    }
    this.now = text;
    this.future = [];
    this.last = at;
    this.open = single && !/\s/.test(d.inserted);
  }

  /** One step back; null when there is none. */
  undo(): string | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(this.now);
    this.now = prev;
    this.open = false;
    return prev;
  }

  /** One step forward again; null when there is none. */
  redo(): string | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(this.now);
    this.now = next;
    this.open = false;
    return next;
  }
}
