import { describe, expect, it, vi } from 'vitest';
import { AddingFiles } from './addingFiles';

const file = (name: string) => ({ name, kind: 'pdf' as const, blob: new Blob([name]) });
const words = (e: unknown, name: string) => `${name}: ${(e as Error).message}`;

describe('files being added', () => {
  it('adds one after the other, and a failure stays with its reason while the others go on', async () => {
    const order: string[] = [];
    const adding = new AddingFiles(async (name) => {
      order.push(name);
      if (name === 'b.pdf') throw new Error('no room');
    }, words, 0);
    const seen: number[] = [];
    adding.subscribe(() => seen.push(adding.rows.length));
    await adding.add([file('a.pdf'), file('b.pdf'), file('c.pdf')]);
    expect(order).toEqual(['a.pdf', 'b.pdf', 'c.pdf']);
    // Nobody had to be watching: the failed file is still here, with its reason.
    expect(adding.rows.map(r => [r.name, r.failed])).toEqual([['b.pdf', 'b.pdf: no room']]);
    expect(adding.anyFailed).toBe(true);
    expect(seen[0]).toBe(3);
    expect([...adding.arrived].sort()).toEqual(['a.pdf', 'c.pdf']);
  });

  it('a file is listed before it leaves "being added"', async () => {
    const adding = new AddingFiles(async () => undefined, words, 0);
    const states: string[] = [];
    adding.listed = async () => { states.push(`listed with ${adding.rows.length} being added`); };
    await adding.add([file('a.pdf')]);
    expect(states).toEqual(['listed with 1 being added']);
    expect(adding.rows).toEqual([]);
  });

  it('"Try again" writes a file once, however often it is pressed, and "Remove" forgets it', async () => {
    let fail = true;
    let release = () => {};
    const write = vi.fn(async () => {
      if (fail) throw new Error('away');
      await new Promise<void>((r) => { release = r; });
    });
    const adding = new AddingFiles(write, words, 0);
    await adding.add([file('a.pdf'), file('b.pdf')]);
    expect(write).toHaveBeenCalledTimes(2);
    fail = false;
    const [a, b] = adding.rows;
    const first = adding.retry(a.id);
    const second = adding.retry(a.id);
    // Not while it is being written.
    adding.remove(a.id);
    expect(adding.rows.map(r => r.name)).toEqual(['a.pdf', 'b.pdf']);
    release();
    await Promise.all([first, second]);
    expect(write).toHaveBeenCalledTimes(3);
    adding.remove(b.id);
    expect(adding.rows).toEqual([]);
    expect(adding.anyFailed).toBe(false);
  });
});
