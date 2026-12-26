import { describe, expect, it } from 'vitest';
import { parseJsonFile, Store } from './store';

describe('parseJsonFile', () => {
  it('reads empty or whitespace-only text as not there yet', () => {
    expect(parseJsonFile('')).toBeNull();
    expect(parseJsonFile('  \n\t ')).toBeNull();
  });

  it('parses a normal object', () => {
    expect(parseJsonFile<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
  });

  it('throws on damaged text', () => {
    expect(() => parseJsonFile('{"a":')).toThrow();
  });
});

/** Fake the folder boundary only. Store still uses its real serialized write queue. */
function testStore(getFileHandle: (name: string) => Promise<unknown>): Store {
  const dir = { getDirectoryHandle: async () => dir, getFileHandle };
  return Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
}

describe('storage failures', () => {
  it('only treats a missing board entry as an empty board', async () => {
    const missing = new DOMException('missing', 'NotFoundError');
    const denied = new DOMException('denied', 'NotAllowedError');
    await expect(testStore(async () => { throw missing; }).loadBoard('g')).resolves.toBeNull();
    await expect(testStore(async () => { throw denied; }).loadBoard('g')).rejects.toBe(denied);
    const stale = testStore(async () => ({ getFile: async () => { throw missing; } }));
    await expect(stale.loadBoard('g')).rejects.toBe(missing);
  });

  it('retries failed log lines before newer lines, once, including concurrent flushes', async () => {
    let failures = 2;
    let disk = '';
    const store = testStore(async () => ({
      getFile: async () => ({ size: disk.length }),
      createWritable: async () => ({
        write: async ({ data }: { data: string }) => {
          if (failures-- > 0) throw new Error('disk full');
          disk += data;
        },
        close: async () => undefined,
      }),
    }));
    const counts: number[] = [];
    const stop = store.subscribeLogErrors(() => counts.push(store.unsavedEvents));
    store.log('g', 'run.jsonl', { type: 'start' });
    const first = store.flushLogs();
    store.log('g', 'run.jsonl', { type: 'end' });
    await Promise.all([first, store.flushLogs()]);
    expect(store.unsavedEvents).toBe(2);
    await store.flushLogs();
    await store.flushLogs();
    stop();
    expect(counts).toEqual([1, 2, 0]);
    expect(disk.trim().split('\n').map(line => JSON.parse(line).type)).toEqual(['start', 'end']);
  });
});

describe('folders and games saved by a newer app', () => {
  /** One folder that answers for every level and counts what would reach the disk. */
  function folder(game: object) {
    const disk = { writes: 0, removed: 0, made: 0 };
    const dir = {
      kind: 'directory',
      getDirectoryHandle: async (_name: string, options?: { create?: boolean }) => {
        if (options?.create) disk.made++;
        return dir;
      },
      removeEntry: async () => { disk.removed++; },
      getFileHandle: async (name: string) => ({
        kind: 'file',
        getFile: async () => new File([name === 'game.json' ? JSON.stringify(game) : 'old text'], name),
        createWritable: async () => { disk.writes++; return { write: async () => {}, close: async () => {}, abort: async () => {} }; },
      }),
      async *[Symbol.asyncIterator]() { yield ['g', dir]; },
    };
    return { dir, disk };
  }
  const game = (formatVersion: number) => ({ id: 'g', name: 'Game', room: 'r', password: 'p', gmId: 'gm_1', players: [], createdAt: '2026-12-25', formatVersion });

  async function writers(store: Store) {
    const files = store.filesOf('g');
    const history = await files.versions!('gm', 'note.md');
    return [
      () => history.keep(new Blob(['previous']), true),
      () => files.write('gm', 'note.md', new Blob(['new'])),
      () => files.rename('gm', 'note.md', 'other.md'),
      () => files.remove('gm', 'note.md'),
      () => store.saveBoard('g', '{}'),
      () => store.setAsideBoard('g', '{}'),
      () => store.saveMedia('g', 'a.webp', new Blob(['x'])),
      () => store.removeGame('g'),
    ];
  }

  it('writes nothing into a read-only folder, including note history and logs', async () => {
    const { dir, disk } = folder(game(1));
    const store: Store = Reflect.construct(Store, [dir, { formatVersion: 99 }, true]);
    for (const write of await writers(store)) await expect(write()).rejects.toThrow();
    store.log('g', 'log.jsonl', { type: 'x' });
    await store.flushLogs();
    // The folder dialog would make the person's folder before it opens.
    await expect(store.showFolder('g', 'gm')).rejects.toThrow(/newer/);
    expect(disk).toEqual({ writes: 0, removed: 0, made: 0 });
  });

  it('does not open a game whose folder is not named after its ID, and says which', async () => {
    // Everything but the list opens games/<game id>/. Opened from another folder, the game would be saved twice.
    const { dir, disk } = folder({ ...game(1), id: 'moved', name: 'Moved by hand' });
    const store: Store = Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
    await expect(store.listGames()).resolves.toEqual([]);
    expect(store.misplaced).toEqual([{ folder: 'g', id: 'moved', name: 'Moved by hand' }]);
    expect(disk).toEqual({ writes: 0, removed: 0, made: 0 });
  });

  it('marks a game found without its key, so the GM is told that earlier links stopped working', async () => {
    const { dir, disk } = folder(game(1));
    const store: Store = Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
    const [found] = await store.listGames();
    expect(found.access?.pin).toHaveLength(87);
    expect(Date.parse(found.rekeyed!)).toBeGreaterThan(0);
    expect(disk.writes).toBe(1);
    // A game that still has its key is neither marked nor rewritten.
    const kept = folder({ ...found, formatVersion: 1, rekeyed: undefined });
    const [same] = await (Reflect.construct(Store, [kept.dir, { formatVersion: 1 }, false]) as Store).listGames();
    expect([same.rekeyed, same.access?.pin, kept.disk.writes]).toEqual([undefined, found.access!.pin, 0]);
  });

  it('applies the same rule to one newer game in a current folder', async () => {
    const { dir, disk } = folder(game(99));
    const store: Store = Reflect.construct(Store, [dir, { formatVersion: 1 }, false]);
    expect(store.frozen('g')).toBe(false);
    await expect(store.listGames()).resolves.toHaveLength(1);
    // What the settings page asks before it offers Start session.
    expect([store.frozen('g'), store.frozen('other'), store.readOnly]).toEqual([true, false, false]);
    for (const write of await writers(store)) await expect(write()).rejects.toThrow();
    store.log('g', 'log.jsonl', { type: 'x' });
    await store.flushLogs();
    // The folder dialog would make the person's folder before it opens.
    await expect(store.showFolder('g', 'gm')).rejects.toThrow(/newer/);
    expect(disk).toEqual({ writes: 0, removed: 0, made: 0 });
    // Another game in the same folder is still writable.
    await store.saveBoard('other', '{}');
    expect(disk.writes).toBe(1);
  });
});
