import { afterEach, expect, it, vi } from 'vitest';
import { Replicas, saveSyncPreferences, syncPreferences, validSync, type SyncBody } from './replicas';
import { digest, Transfers, type Block } from './transfer';

vi.mock('./localData', () => ({
  LocalData: class extends Map {
    constructor() { super(); }
    put(key: string, value: string) { this.set(key, value); }
  },
}));

const file = { name: 'Notes.md', at: 1, bytes: 3, hash: '0'.repeat(64) };
afterEach(() => { vi.unstubAllGlobals(); });

it('defaults to GM storage and player uploads, preserving saved settings per seat', () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null });
  const gm = syncPreferences('table-gm', 'gm');
  const player = syncPreferences('table-ann', 'player');
  expect(gm.flags).toMatchObject({ mine: false, host: true });
  expect(player.flags).toMatchObject({ mine: true, host: false });
  saved.set(gm.key, JSON.stringify({ mine: true, host: false, last: 42 }));
  saved.set(player.key, JSON.stringify({ mine: false, host: true }));
  expect(syncPreferences('table-gm', 'gm').flags).toEqual({ mine: true, host: false, last: 42 });
  expect(syncPreferences('table-ann', 'player').flags).toMatchObject({ mine: false, host: true });
  expect(syncPreferences('table-ann', 'player', true).flags.host).toBe(false);
  expect(syncPreferences('table-bob', 'player', true).flags).toMatchObject({ mine: true, host: false });
});

it('saves only the changed preference and keeps role defaults for missing switches', () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  const gm = syncPreferences('table-gm', 'gm');
  saveSyncPreferences(gm.key, { mine: false });
  expect(JSON.parse(saved.get(gm.key)!)).toEqual({ mine: false });
  expect(syncPreferences('table-gm', 'gm').flags.host).toBe(true);
  const player = syncPreferences('table-ann', 'player');
  saveSyncPreferences(player.key, { last: 42 });
  expect(syncPreferences('table-ann', 'player').flags).toEqual({ mine: true, host: false, last: 42 });
  saveSyncPreferences(player.key, { mine: false });
  saveSyncPreferences(player.key, { host: true });
  expect(syncPreferences('table-ann', 'player').flags).toEqual({ mine: false, host: true, last: 42 });
});

it.each(['invalid json', 'null', '{}', '[]', '{"mine":"false"}', '{"mine":false,"host":false}'])('keeps sync off for unreadable or disabled settings (%s)', saved => {
  vi.stubGlobal('localStorage', { getItem: () => saved });
  expect(syncPreferences('table-ann', 'player').flags.mine).toBe(false);
  expect(syncPreferences('table-gm', 'gm').flags.host).toBe(false);
});

it('rejects invalid inventories, non-personal files and oversized metadata', () => {
  for (const f of [{ ...file, name: '../Notes.md' }, { ...file, name: 'settings.json' },
    { ...file, bytes: 20_000_000 }, { ...file, prop: 'extra' }, { ...file, hash: 'invalid' }]) {
    expect(validSync({ op: 'index', files: [f] })).toBe(false);
  }
  expect(validSync({ op: 'index', files: Array(101).fill(file) })).toBe(false);
});

it('a new device pauses for Low bandwidth mode and never overwrites a different replica', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const sent: SyncBody[] = [];
  const sync = new Replicas('new', 'player', true, {
    peers: () => ['bob'], ready: () => true, savingData: () => true,
    send: (_, msg) => !!sent.push(msg), changed() {},
    list: async () => [file], read: async () => new Blob(['new']), save: async () => 'copy.md',
  });
  sync.set('host', true);
  sync.tick();
  expect(sync.flags.mine).toBe(true);
  expect(sync.flags.host).toBe(false);
  expect(sent).toEqual([]);
  sync.retry();
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  sync.receive('bob', { op: 'index', files: [file] });
  await vi.waitFor(() => expect(sync.status).toContain('Different copies'));
  expect(sync.available[0].conflict).toBe(true);
  expect(sent).toEqual([{ op: 'probe' }]);
  sync.tick(Date.now() + 61_000);
  expect(sync.paused).toBe(true);
});

it('retries missing blocks, ignores other peers and rejects byte corruption', async () => {
  const sent: Block[] = [];
  const t = new Transfers((_, msg) => !!sent.push(msg));
  const pending = t.fetch('bob', 'id', 3, await digest(new Blob(['new'])));
  const wrong = { op: 'data', token: 'id', i: 0, data: btoa('old') } as const;
  await t.receive('ann', wrong);
  t.tick(Date.now() + 5000);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  await t.receive('bob', wrong);
  await expect(pending).rejects.toThrow(/did not match/);
});

function restoreFixture() {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const reads: Block[] = [];
  const requests: Extract<SyncBody, { op: 'request' }>[] = [];
  const save = vi.fn(async () => 'Map.png');
  const sync = new Replicas('game', 'player', false, {
    peers: () => ['gm'], ready: () => true, savingData: () => false,
    list: async () => [], read: async () => new Blob(), save, changed() {},
    send: (_, msg) => {
      if (msg.op === 'read') reads.push(msg);
      if (msg.op === 'request') requests.push(msg);
      return true;
    },
  });
  return { sync, reads, requests, save };
}

it('restores a 3.2 MB file even when the 267 blocks take over three minutes', async () => {
  const { sync, reads, requests, save } = restoreFixture();
  const blob = new Blob([new Uint8Array(3_200_000)]);
  const map = { ...file, name: 'Map.png', bytes: blob.size, hash: await digest(blob) };
  let now = Date.now();
  const host = new Transfers((_, block) => { sync.receive('gm', block); return true; }, () => true);
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
  const timer = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (fn: () => void, ms: number) => {
    if (ms !== 750) return timer(fn, ms);
    now += ms;
    fn();
  });
  try {
    sync.restore('gm', map);
    const offer = { ...requests[0], op: 'restore' as const, token: host.offer('p', blob) };
    sync.receive('gm', offer);
    sync.receive('gm', offer);
    let blocks = 0;
    while (reads.length) {
      await host.receive('p', reads.shift()!);
      sync.tick(now);
      blocks++;
    }
    expect(blocks).toBe(267);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(sync.error).toBe('');
    expect(sync.busy).toBe(false);
  } finally { clock.mockRestore(); sync.stop(); }
});

it('bounds a missing answer, ignores stale replies and retries stalled blocks before giving up', async () => {
  const { sync, reads, requests, save } = restoreFixture();
  sync.restore('gm', file);
  sync.tick(Date.now() + 91_000);
  expect(sync.busy).toBe(false);
  sync.restore('gm', file);
  const answer = (i: number) => ({ ...requests[i], op: 'restore' as const, token: crypto.randomUUID() });
  sync.receive('gm', answer(0));
  expect(reads).toHaveLength(0);
  sync.receive('gm', answer(1));
  for (let i = 1; i <= 5; i++) sync.tick(Date.now() + i * 5000);
  await vi.waitFor(() => expect(sync.busy).toBe(false));
  expect(reads).toHaveLength(5);
  expect(sync.error).toContain('Peer unavailable');
  expect(save).not.toHaveBeenCalled();
  sync.stop();
});

/** An owner with one local note and one backup peer whose answers the test writes by hand. */
function ownerFixture(text: string) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
  const sent: SyncBody[] = [];
  const save = vi.fn(async () => 'Notes (restored).md');
  const sync = new Replicas('owner', 'player', false, {
    peers: () => ['bob'], ready: () => true, savingData: () => false, changed() {},
    list: async () => [{ name: 'Notes.md', at: 2, bytes: text.length }], read: async () => new Blob([text]), save,
    send: (_, msg) => !!sent.push(msg),
  });
  const puts = () => sent.filter(m => m.op === 'put') as Extract<SyncBody, { op: 'put' }>[];
  return { sync, sent, save, puts };
}

it('a restored conflict is settled: the next push replaces the copy the peer holds', async () => {
  const { sync, sent, save, puts } = ownerFixture('new');
  const old = new Blob(['old']);
  const theirs = { name: 'Notes.md', at: 1, bytes: old.size, hash: await digest(old) };
  const host = new Transfers((_, block) => { sync.receive('bob', block); return true; });
  try {
    sync.tick();
    await vi.waitFor(() => expect(sent).toContainEqual({ op: 'probe' }));
    sync.receive('bob', { op: 'index', files: [theirs] });
    await vi.waitFor(() => expect(sync.status).toContain('Different copies'));
    expect(puts()).toEqual([]);

    sync.restore('bob', theirs);
    const request = sent.find(m => m.op === 'request') as Extract<SyncBody, { op: 'request' }>;
    sync.receive('bob', { ...request, op: 'restore', token: host.offer('owner', old) });
    await vi.waitFor(async () => {
      const read = sent.find(m => m.op === 'read');
      if (read) { sent.splice(sent.indexOf(read), 1); await host.receive('owner', read as Block); }
      expect(save).toHaveBeenCalledOnce();
      expect(sync.busy).toBe(false);
    });

    sync.receive('bob', { op: 'index', files: [theirs] });
    await vi.waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({ file: { name: 'Notes.md', hash: await digest(new Blob(['new'])) }, base: theirs.hash });
  } finally { sync.stop(); }
});

it('does not offer a file again while a slow peer is still reading it', async () => {
  const { sync, sent, puts } = ownerFixture('x'.repeat(40_000));
  let now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    sync.tick(now);
    await vi.waitFor(() => expect(sent).toContainEqual({ op: 'probe' }));
    sync.receive('bob', { op: 'index', files: [] });
    await vi.waitFor(() => expect(puts()).toHaveLength(1));
    const { token } = puts()[0];
    // The peer needs four minutes and asks for a block every 20 seconds.
    for (let i = 0; i < 12; i++) {
      now += 20_000;
      sync.receive('bob', { op: 'read', token, i: 0 });
      sync.tick(now);
      await vi.waitFor(() => expect(sent.filter(m => m.op === 'probe').length).toBeGreaterThan(i + 1));
      sync.receive('bob', { op: 'index', files: [] });
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(puts()).toHaveLength(1);
    expect(sync.error).toBe('');
    // Once the peer has gone quiet for a minute, the file is offered again.
    now += 61_000;
    sync.tick(now);
    await vi.waitFor(() => expect(sent.filter(m => m.op === 'probe').length).toBeGreaterThan(13));
    sync.receive('bob', { op: 'index', files: [] });
    await vi.waitFor(() => expect(puts()).toHaveLength(2));
  } finally { clock.mockRestore(); sync.stop(); }
});

it('keeps two transfers with one peer apart', async () => {
  const blocks: Block[] = [];
  const a = new Transfers((_, block) => !!blocks.push(block));
  const first = a.offer('bob', new Blob(['one']));
  const second = a.offer('bob', new Blob(['two']));
  await a.receive('bob', { op: 'read', token: first, i: 0 });
  await a.receive('bob', { op: 'read', token: second, i: 0 });
  await a.receive('ann', { op: 'read', token: second, i: 0 });
  expect(blocks.map(b => b.op === 'data' && atob(b.data))).toEqual(['one', 'two']);
});
