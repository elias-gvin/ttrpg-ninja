import { afterEach, expect, it, vi } from 'vitest';
import { PersonalFiles } from './personalFiles';

function setup() {
  const saved = new Map<string, unknown>();
  const store = {
    put: (v: unknown, key: string[]) => saved.set(JSON.stringify(key), v),
    get: (key: string[]) => ({ result: saved.get(JSON.stringify(key)) }),
  };
  vi.stubGlobal('indexedDB', { open() {
    const open = {
      onsuccess: () => {},
      result: {
        close() {},
        transaction() {
          const tx = { objectStore: () => store, oncomplete: () => {} };
          queueMicrotask(() => tx.oncomplete());
          return tx;
        },
      },
    };
    queueMicrotask(() => open.onsuccess());
    return open;
  } });
  const dirs = new Set<string>();
  const parent = {
    name: 'Files',
    queryPermission: vi.fn().mockResolvedValue('prompt'),
    requestPermission: vi.fn().mockResolvedValue('granted'),
    getDirectoryHandle: vi.fn(async (name: string, opts: { create: boolean }) => {
      if (opts.create) dirs.add(name);
      if (!dirs.has(name)) throw new DOMException('Missing', 'NotFoundError');
      return { name };
    }),
  };
  const pick = vi.fn().mockResolvedValue(parent);
  vi.stubGlobal('window', { showDirectoryPicker: pick });
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => parent } });
  const activated = vi.fn();
  const file = (room = 'room', seat = 'p1') => new PersonalFiles(room, seat, vi.fn(), undefined, activated);
  return { file, parent, dirs, pick, activated };
}

afterEach(() => vi.unstubAllGlobals());

it('restores browser files by room and seat without creating missing folders', async () => {
  const { file, dirs } = setup();
  await file().choose('browser');
  const current = file();
  await current.restore();
  expect(current.host).toBeTruthy();
  const host = current.host;
  await current.restore();
  expect(current.host).toBe(host);
  for (const other of [file('room', 'P1'), file('another')]) {
    await other.restore();
    expect(other.host).toBeNull();
    await other.choose('browser');
  }
  expect(dirs.size).toBe(3);
  dirs.clear();
  const gone = file();
  await gone.restore();
  expect(gone.error).toContain('missing');
  expect(gone.host).toBeNull();
  expect(dirs.size).toBe(0);
});

it('requires a gesture for reconnect and preserves the current host on picker cancellation', async () => {
  const { file, parent, pick, activated } = setup();
  await file().choose('folder');
  const id = activated.mock.calls[0][0];
  expect(activated).toHaveBeenCalledWith(expect.any(String), true);
  const next = file();
  await next.restore();
  expect(next.needsPermission).toBe(true);
  expect(parent.requestPermission).not.toHaveBeenCalled();
  await next.choose('reconnect');
  expect(activated).toHaveBeenLastCalledWith(id, false);
  expect(next.location).toMatch(/^Files\/Table-/);
  const host = next.host;
  expect(host).toBeTruthy();
  pick.mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'));
  await next.choose('folder');
  expect(next.host).toBe(host);
  expect(next.busy).toBe(false);
  expect(next.error).toBe('');
});
