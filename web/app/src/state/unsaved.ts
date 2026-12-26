import { FileProblem, fileMessage, type FileEntry } from './files';

export const RETRY_MS = 5000;
export const AUTOSAVE_MS = 1000;
export const MAX_UNSAVED_MS = 5000;

export function saveDelay(now: number, dirtySince: number): number {
  return Math.max(0, Math.min(AUTOSAVE_MS, dirtySince + MAX_UNSAVED_MS - now));
}

type Write = (name: string, text: string, base: number, force?: boolean) => Promise<FileEntry>;
type Snapshot = { text: string; base: number } & (
  | { save: 'saved' | 'dirty' | 'saving' }
  | { save: 'conflict'; why: 'changed' | 'missing' | 'exists' }
  | { save: 'error'; error: string; retryAt?: number }
);

/** The same draft owns the write before, during and after an editor remount. */
export class NoteDraft {
  private state: Snapshot;
  private saved: string;
  private since?: number;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly listeners = new Set<() => void>();

  constructor(readonly name: string, text: string, base: number, private write: Write, private changed: () => void) {
    this.saved = text;
    this.state = { text, base, save: 'saved' };
  }

  get text() { return this.state.text; }
  get conflict() { return this.state.save === 'conflict' ? this.state.why : undefined; }
  get failed() { return this.state.save === 'error' || this.state.save === 'conflict'; }
  snapshot = (): Readonly<Snapshot> => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  private update(state: Snapshot) {
    const previous = this.state.save;
    this.state = state;
    // Typing should update the editor without rerendering the whole table on every key.
    if (previous !== state.save) this.changed();
    for (const fn of this.listeners) fn();
  }

  edit(text: string) {
    const state = this.state;
    if (state.save === 'saving' || state.save === 'conflict') return this.update({ ...state, text });
    if (text === this.saved) return this.discard();
    if (state.save === 'error' && state.retryAt) return this.update({ ...state, text });
    const now = Date.now();
    this.since ??= now;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), saveDelay(now, this.since));
    this.update({ text, base: state.base, save: 'dirty' });
  }

  discard() {
    if (this.state.save === 'saving') return;
    clearTimeout(this.timer);
    this.since = undefined;
    this.update({ text: this.saved, base: this.state.base, save: 'saved' });
  }

  async flush(force = false) {
    const { text, base, save } = this.state;
    if (save === 'saved' || save === 'saving' || (save === 'conflict' && !force)) return;
    clearTimeout(this.timer);
    this.since = undefined;
    this.update({ text, base, save: 'saving' });
    let entry: FileEntry;
    try {
      entry = await this.write(this.name, text, base, force);
    } catch (e) {
      const why = e instanceof FileProblem ? e.code : undefined;
      if (why === 'changed' || why === 'missing' || why === 'exists') {
        return this.update({ text: this.text, base, save: 'conflict', why });
      }
      const retry = why === 'failed' || why === 'denied';
      if (retry) this.timer = setTimeout(() => void this.flush(), RETRY_MS);
      this.update({ text: this.text, base, save: 'error', error: fileMessage(e, this.name),
        retryAt: retry ? Date.now() + RETRY_MS : undefined });
      return;
    }
    // Even undo to the original disk text needs a second write if the first one landed.
    this.saved = text;
    this.update({ text: this.text, base: entry.at, save: this.text === text ? 'saved' : 'dirty' });
    if (this.text !== text) await this.flush();
  }
}

/** Only unfinished drafts outlive their editor. Clean notes reopen from disk. */
export class UnsavedNotes {
  private readonly pending = new Map<string, NoteDraft>();
  get notes(): ReadonlyMap<string, NoteDraft> { return this.pending; }
  private readonly listeners = new Set<() => void>();
  constructor(private write: Write) {}

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  open(name: string, text: string, base: number) {
    const pending = this.pending.get(name);
    if (pending) return pending;
    const draft = new NoteDraft(name, text, base, this.write, () => {
      const hadDrafts = this.pending.size > 0;
      if (draft.snapshot().save === 'saved') this.pending.delete(name);
      else this.pending.set(name, draft);
      if (hadDrafts !== (this.pending.size > 0) && typeof window !== 'undefined') {
        if (hadDrafts) window.removeEventListener('beforeunload', this.warn);
        else window.addEventListener('beforeunload', this.warn);
      }
      for (const fn of this.listeners) fn();
    });
    return draft;
  }

  private warn = (e: BeforeUnloadEvent) => e.preventDefault();

  get anyTroubled() {
    for (const draft of this.pending.values()) if (draft.failed) return true;
    return false;
  }
}
