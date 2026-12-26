// Notes whose editor closed before their text was saved (review of N11): the GM's page was
// away, did not answer, or the file had changed or gone in the game's folder. The text is
// kept here for as long as the page is open, tried again every RETRY_MS while there is hope,
// and handed back to the editor when the note is opened again. The browser asks before the
// page is left while anything is kept here.

import type { FileEntry, FileError } from './files';

/** A save that failed because the GM's page was away is tried again after this long. */
export const RETRY_MS = 5000;
/** Autosave this long after the last key (N11). */
export const AUTOSAVE_MS = 1000;
/**
 * ...and at least this often while typing goes on without a pause, so a long paragraph is
 * never one big unsaved piece (the GM, 2026-12-19: "reduce situations when changes are not saved").
 */
export const MAX_UNSAVED_MS = 5000;

/**
 * How long to wait before saving, after a key at `now`, when the text has been changed
 * and not sent since `dirtySince`: AUTOSAVE_MS after the last key, but never later than
 * MAX_UNSAVED_MS after the first change not sent.
 */
export function saveDelay(now: number, dirtySince: number, autosave = AUTOSAVE_MS, most = MAX_UNSAVED_MS): number {
  return Math.max(0, Math.min(autosave, dirtySince + most - now));
}

export interface Unsaved {
  text: string;
  /** When the writer last read or saved the file (FileEntry.at); absent for a note never saved. */
  base?: number;
  /** Set when trying again cannot help (the file changed or went in the folder, a name clash…): the editor asks. */
  stuck?: FileError;
  /** A try to save it failed at least once (it is not merely waiting for its first try). */
  failed?: true;
}

/**
 * A failure worth trying again later: the GM's page away, slow or busy; or "denied" from a
 * GM's page that has just come back and not let this page in again yet (a page really
 * turned away leaves the table, and its tries with it).
 */
export const passing = (code: FileError | undefined) => code === 'away' || code === 'timeout' || code === 'failed' || code === 'busy' || code === 'denied';

type Write = (name: string, text: string, base?: number) => Promise<FileEntry>;
type Problem = (e: unknown) => FileError | undefined;

export class UnsavedNotes {
  /** By file name (one person's own files). */
  readonly notes = new Map<string, Unsaved>();
  /** Notes open in an editor whose last save failed (the editor says so with failing()). */
  readonly failingOpen = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private readonly closing = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private readonly warn = (e: BeforeUnloadEvent) => {
    if (this.notes.size) e.preventDefault();
  };
  private listening = false;

  constructor(private readonly write: Write, private readonly problem: Problem, private readonly retryMs = RETRY_MS) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** An editor closed with this text not saved: keep it, and try now unless it is stuck. */
  keep(name: string, draft: Unsaved, pending?: { write: Promise<FileEntry>; text: string }): void {
    const u = { ...draft };
    this.notes.set(name, u);
    // Keep the reload guard and the draft alive while a closing editor's write finishes.
    // Its result is the base for the next edit, even if the user pressed Undo meanwhile.
    if (pending) {
      this.closing.set(name, pending.write.then(entry => {
        if (this.notes.get(name) !== u) return;
        if (pending.text === u.text) this.notes.delete(name);
        else {
          u.base = entry.at;
          return this.save(name, u);
        }
      }, e => this.failed(u, e)).finally(() => {
        this.closing.delete(name);
        this.changed();
        if (this.notes.get(name) === u && !u.stuck) this.soon(this.retryMs);
      }));
    } else if (!u.stuck) this.soon(0);
    this.changed();
  }

  /** An open editor's save failed (true) or went through again (false). */
  failing(name: string, yes: boolean): void {
    if (yes === this.failingOpen.has(name)) return;
    if (yes) this.failingOpen.add(name);
    else this.failingOpen.delete(name);
    this.changed();
  }

  /** Is this note not saved because saving it failed (open or not)? The list marks it in red. */
  troubled(name: string): boolean {
    const u = this.notes.get(name);
    return this.failingOpen.has(name) || !!u?.failed || !!u?.stuck;
  }

  /** Is any note of this person not saved because saving it failed? The 📁 icon gets a red dot. */
  get anyTroubled(): boolean {
    if (this.failingOpen.size) return true;
    for (const u of this.notes.values()) if (u.failed || u.stuck) return true;
    return false;
  }

  /** Waits for a round of saves under way, so a read after it sees the file as saved. */
  async settle(name: string): Promise<void> {
    await this.closing.get(name);
    await this.running;
  }

  /** The editor opens the note again: it takes the text over (and the tries stop). */
  take(name: string): Unsaved | undefined {
    const u = this.notes.get(name);
    if (u) {
      this.notes.delete(name);
      this.changed();
    }
    return u;
  }

  private soon(ms: number): void {
    if (this.timer || this.running) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.running = this.tryAll().finally(() => {
        this.running = null;
        if ([...this.notes.values()].some((u) => !u.stuck)) this.soon(this.retryMs);
      });
    }, ms);
  }

  private async tryAll(): Promise<void> {
    for (const [name, u] of [...this.notes]) {
      if (u.stuck || this.closing.has(name)) continue;
      await this.save(name, u);
    }
    this.changed();
  }

  private async save(name: string, u: Unsaved) {
    try {
      await this.write(name, u.text, u.base);
      if (this.notes.get(name) === u) this.notes.delete(name);
    } catch (e) {
      this.failed(u, e);
    }
  }

  private failed(u: Unsaved, e: unknown) {
    const code = this.problem(e);
    u.failed = true;
    if (!passing(code)) u.stuck = code ?? 'failed';
  }

  private changed(): void {
    const want = this.notes.size > 0;
    if (want !== this.listening && typeof window !== 'undefined') {
      if (want) window.addEventListener('beforeunload', this.warn);
      else window.removeEventListener('beforeunload', this.warn);
      this.listening = want;
    }
    for (const fn of this.listeners) fn();
  }
}
