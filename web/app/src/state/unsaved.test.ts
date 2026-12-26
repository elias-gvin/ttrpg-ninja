import { describe, expect, it } from 'vitest';
import type { FileEntry, FileError } from './files';
import { AUTOSAVE_MS, MAX_UNSAVED_MS, saveDelay, UnsavedNotes } from './unsaved';

class Problem extends Error {
  constructor(readonly code: FileError) { super(code); }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('notes closed before they were saved (review of N11)', () => {
  it('keeps the text and tries again while storage is unavailable, until it is saved', async () => {
    let up = false;
    const saved: string[] = [];
    const notes = new UnsavedNotes(async (name, text, base) => {
      if (!up) throw new Problem('failed');
      saved.push(`${name}:${text}:${base}`);
      return { name, bytes: text.length, at: 9 } as FileEntry;
    }, (e) => (e as Problem).code, 20);
    notes.keep('Sheet.md', { text: 'HP 11', base: 3 });
    await wait(50);
    expect(notes.notes.get('Sheet.md')).toEqual({ text: 'HP 11', base: 3, failed: true });
    expect(notes.anyTroubled).toBe(true);
    expect(notes.troubled('Sheet.md')).toBe(true);
    up = true;
    await wait(50);
    expect(saved).toEqual(['Sheet.md:HP 11:3']);
    expect(notes.notes.size).toBe(0);
  });

  it('tries again after "denied" from a GM page that has just come back and not let this page in yet', async () => {
    let tries = 0;
    const notes = new UnsavedNotes(async (name, text) => {
      if (++tries === 1) throw new Problem('denied');
      return { name, bytes: text.length, at: 9 } as FileEntry;
    }, (e) => (e as Problem).code, 20);
    notes.keep('Sheet.md', { text: 'HP 11', base: 3 });
    await wait(10);
    expect(notes.anyTroubled).toBe(true);
    await wait(50);
    expect(tries).toBe(2);
    expect(notes.notes.size).toBe(0);
    expect(notes.anyTroubled).toBe(false);
  });

  it('stops trying when the file changed or went, and hands the text back to the editor', async () => {
    let tries = 0;
    const notes = new UnsavedNotes(async () => {
      tries++;
      throw new Problem('changed');
    }, (e) => (e as Problem).code, 10);
    notes.keep('a.md', { text: 'mine', base: 1 });
    await wait(60);
    expect(tries).toBe(1);
    await notes.settle('a.md');
    expect(notes.take('a.md')).toEqual({ text: 'mine', base: 1, stuck: 'changed', failed: true });
    expect(notes.take('a.md')).toBeUndefined();
  });

  it('a note already stuck is not tried at all', async () => {
    let tries = 0;
    const notes = new UnsavedNotes(async () => { tries++; return { name: 'a.md', bytes: 0, at: 0 }; }, () => undefined, 10);
    notes.keep('a.md', { text: 'x', stuck: 'missing' });
    await wait(30);
    expect(tries).toBe(0);
    expect(notes.notes.has('a.md')).toBe(true);
  });

  it('holds a closing editor’s latest draft until both the pending save and its successor finish', async () => {
    let finish!: (entry: FileEntry) => void;
    const write = new Promise<FileEntry>(resolve => { finish = resolve; });
    const saved: (number | string | undefined)[] = [];
    const notes = new UnsavedNotes(async (name, text, base) => {
      saved.push(text, base);
      return { name, bytes: 0, at: 9 };
    }, () => undefined);
    notes.keep('a.md', { text: '', base: 1 }, { write, text: 'undone' });
    expect(notes.notes.get('a.md')?.text).toBe('');
    const reopening = notes.settle('a.md');
    finish({ name: 'a.md', bytes: 6, at: 5 });
    await reopening;
    expect(saved).toEqual(['', 5]);
    expect(notes.notes.size).toBe(0);
  });

  it('does not retry a closing save over another edit on disk', async () => {
    const notes = new UnsavedNotes(async () => { throw new Error('unexpected'); }, e => (e as Problem).code);
    notes.keep('a.md', { text: 'later' }, { write: Promise.reject(new Problem('changed')), text: 'first' });
    await notes.settle('a.md');
    expect(notes.take('a.md')).toEqual({ text: 'later', failed: true, stuck: 'changed' });
  });
});

describe('when a note being written is saved (the GM, 2026-12-19)', () => {
  it('saves a moment after the last key', () => {
    expect(saveDelay(1000, 1000)).toBe(AUTOSAVE_MS);
    expect(saveDelay(3000, 1000)).toBe(AUTOSAVE_MS);
  });

  it('saves at least every few seconds while typing goes on', () => {
    // Typing since t=0: at t=4500 the next save is due at t=5000, not a second after the key.
    expect(saveDelay(4500, 0)).toBe(MAX_UNSAVED_MS - 4500);
    expect(saveDelay(4999, 0)).toBe(1);
    expect(saveDelay(7000, 0)).toBe(0);
  });
});

describe('the red marks for a note whose save failed', () => {
  it('counts an open editor that says its save failed, and forgets it when it saves', () => {
    const notes = new UnsavedNotes(async () => ({ name: 'a.md', bytes: 0, at: 1 }), () => undefined, 10);
    let told = 0;
    notes.subscribe(() => told++);
    expect(notes.anyTroubled).toBe(false);
    notes.failing('a.md', true);
    notes.failing('a.md', true);
    expect(notes.anyTroubled).toBe(true);
    expect(notes.troubled('a.md')).toBe(true);
    expect(notes.troubled('b.md')).toBe(false);
    notes.failing('a.md', false);
    expect(notes.anyTroubled).toBe(false);
    expect(told).toBe(2);
  });

  it('does not count a note handed over that has not failed yet', () => {
    const notes = new UnsavedNotes(() => new Promise<FileEntry>(() => undefined), () => undefined, 10);
    notes.keep('a.md', { text: 'x' });
    expect(notes.notes.size).toBe(1);
    expect(notes.anyTroubled).toBe(false);
  });
});
