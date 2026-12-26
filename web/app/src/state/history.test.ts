import { describe, expect, it } from 'vitest';
import { caretAfter, diff, MAX_STEPS, TextHistory } from './history';

/** Types `text` one key at a time into h, `gap` ms apart, from time `t`; returns the time after. */
function typeIn(h: TextHistory, text: string, t: number, gap = 100): number {
  let now = h.text;
  for (const ch of text) {
    now += ch;
    h.record(now, t);
    t += gap;
  }
  return t;
}

describe('where two texts differ', () => {
  it('finds what was put in and taken out', () => {
    expect(diff('abc', 'abXc')).toEqual({ at: 2, removed: 0, inserted: 'X' });
    expect(diff('abc', 'ac')).toEqual({ at: 1, removed: 1, inserted: '' });
    expect(diff('aaa', 'aaaa')).toEqual({ at: 3, removed: 0, inserted: 'a' });
    expect(diff('hello', 'help')).toEqual({ at: 3, removed: 2, inserted: 'p' });
    expect(caretAfter('abc', 'abXYc')).toBe(4);
    expect(caretAfter('abXYc', 'abc')).toBe(2);
  });
});

describe('undo and redo of a note (the GM, 2026-12-19)', () => {
  it('nothing to undo or redo at first', () => {
    const h = new TextHistory('start');
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBeNull();
    expect(h.text).toBe('start');
  });

  it('one word typed quickly is one step, up to and including the space', () => {
    const h = new TextHistory('');
    const t = typeIn(h, 'Hello ', 0);
    typeIn(h, 'world', t);
    expect(h.text).toBe('Hello world');
    expect(h.undo()).toBe('Hello ');
    expect(h.undo()).toBe('');
    expect(h.canUndo).toBe(false);
    expect(h.redo()).toBe('Hello ');
    expect(h.redo()).toBe('Hello world');
    expect(h.canRedo).toBe(false);
  });

  it('a pause starts a new step', () => {
    const h = new TextHistory('');
    typeIn(h, 'ab', 0, 100);
    h.record('abc', 5000);
    expect(h.undo()).toBe('ab');
  });

  it('a paste is a step of its own', () => {
    const h = new TextHistory('');
    typeIn(h, 'ab', 0);
    h.record('ab PASTED', 250);
    h.record('ab PASTEDx', 300);
    expect(h.undo()).toBe('ab PASTED');
    expect(h.undo()).toBe('ab');
  });

  it('typing after an undo drops the steps forward', () => {
    const h = new TextHistory('');
    typeIn(h, 'one ', 0);
    typeIn(h, 'two', 1000);
    h.undo();
    h.record('one x', 3000);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe('one ');
  });

  it('typing just after an undo does not join the step it went back to', () => {
    const h = new TextHistory('');
    typeIn(h, 'abc', 0);
    expect(h.undo()).toBe('');
    h.record('x', 350);
    expect(h.undo()).toBe('');
    expect(h.canUndo).toBe(false);
  });

  it('drops the oldest large snapshots while preserving undo and redo', () => {
    const text = 'x'.repeat(9_999_999);
    const h = new TextHistory(text + '0');
    for (let i = 1; i <= 5; i++) h.record(text + i, i * 1000);
    for (let i = 4; i >= 1; i--) expect(h.undo()?.at(-1)).toBe(String(i));
    expect(h.canUndo).toBe(false);
    expect(h.redo()?.at(-1)).toBe('2');
  });

  it('keeps at most MAX_STEPS steps', () => {
    const h = new TextHistory('');
    let text = '';
    for (let i = 0; i < MAX_STEPS + 50; i++) {
      text += 'w ';
      h.record(text, i * 10_000);
    }
    let n = 0;
    while (h.undo() !== null) n++;
    expect(n).toBe(MAX_STEPS);
  });
});
