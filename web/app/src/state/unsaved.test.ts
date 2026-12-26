import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileProblem, type FileEntry } from './files';
import { AUTOSAVE_MS, MAX_UNSAVED_MS, RETRY_MS, UnsavedNotes } from './unsaved';

const name = 'Sheet.md';
const entry = { name, bytes: 1, at: 5 };

describe('one draft across editor lifetimes', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('debounces edits, caps the delay under continuous typing and cancels on undo', async () => {
    const write = vi.fn(async () => entry);
    const notes = new UnsavedNotes(write);
    const draft = notes.open(name, 'A', 1);
    draft.edit('B');
    draft.edit('A');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    expect(write).not.toHaveBeenCalled();
    expect(notes.notes.size).toBe(0);
    for (let time = 0; time < MAX_UNSAVED_MS; time += 500) {
      draft.edit(String(time));
      expect(write).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(write).toHaveBeenCalledOnce();
    draft.edit('new');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it.each(['denied', 'failed'] as const)('retries %s once with the latest text after closing and reopening', async code => {
    const write = vi.fn(async () => entry).mockRejectedValueOnce(new FileProblem(code));
    const notes = new UnsavedNotes(write);
    const draft = notes.open(name, 'A', 1);
    draft.edit('B');
    expect(notes.anyTroubled).toBe(false);
    await draft.flush();
    expect(notes.anyTroubled).toBe(true);
    expect(notes.notes.get(name)?.failed).toBe(true);
    const reopened = notes.open(name, 'A', 1);
    expect(reopened).toBe(draft);
    reopened.edit('C');
    await vi.advanceTimersByTimeAsync(RETRY_MS - 1);
    expect(write).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenLastCalledWith(name, 'C', 1, false);
    expect(notes.notes.size).toBe(0);
    expect(notes.anyTroubled).toBe(false);
  });

  it.each(['changed', 'missing', 'exists'] as const)('keeps %s until the user decides', async code => {
    const write = vi.fn(async () => entry).mockRejectedValueOnce(new FileProblem(code));
    const notes = new UnsavedNotes(write);
    const draft = notes.open(name, 'A', 1);
    draft.edit('B');
    await draft.flush();
    const reopened = notes.open(name, 'external', 99);
    reopened.edit('C');
    await reopened.flush();
    await vi.advanceTimersByTimeAsync(2 * RETRY_MS);
    expect(write).toHaveBeenCalledOnce();
    expect(reopened.snapshot()).toMatchObject({ text: 'C', base: 1, why: code });
    if (code === 'exists') reopened.discard();
    else {
      await reopened.flush(true);
      expect(write).toHaveBeenLastCalledWith(name, 'C', 1, true);
    }
    expect(notes.notes.size).toBe(0);
  });

  it('guards reload through an in-flight undo and its follow-up write', async () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    const mayLeave = () => target.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    let finish!: (value: FileEntry) => void;
    const write = vi.fn(async () => ({ ...entry, at: 9 }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const notes = new UnsavedNotes(write);
    const draft = notes.open(name, 'A', 1);
    draft.edit('B');
    expect(mayLeave()).toBe(false);
    const first = draft.flush();
    draft.edit('A');
    await draft.flush();
    expect(mayLeave()).toBe(false);
    expect(notes.open(name, 'B', 5)).toBe(draft);
    expect(write).toHaveBeenCalledOnce();
    finish(entry);
    await first;
    expect(write).toHaveBeenLastCalledWith(name, 'A', 5, false);
    expect(draft.snapshot()).toEqual({ save: 'saved', text: 'A', base: 9 });
    expect(mayLeave()).toBe(true);
    expect(notes.open(name, 'external', 10).text).toBe('external');
  });

  it('retains edits made during a conflicting write without retrying over disk', async () => {
    const write = vi.fn(async () => { throw new FileProblem('changed'); });
    const notes = new UnsavedNotes(write);
    const draft = notes.open(name, 'A', 1);
    draft.edit('B');
    const pending = draft.flush();
    draft.edit('C');
    await pending;
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(write).toHaveBeenCalledOnce();
    expect(notes.notes.get(name)?.snapshot()).toMatchObject({ why: 'changed', text: 'C' });
  });
});
