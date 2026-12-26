import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validBackup, type BackupBody } from '../protocol/backup';
import { Backup, backupChoice } from './backup';
import { BackupHost, KEEP_DELETED_MS, backupLimit, backupOverview } from './backupHost';
import { cleanBackupSettings, type BackupSettings } from './game';
import { memoryBackups } from './backupFolder';
import { FileWorkspace } from './fileWorkspace';
import { FilesHost, MAX_FILES, memoryDisk } from './files';
import { LocalData } from './localData';
import { digest } from './transfer';

vi.mock('./localData', () => ({
  LocalData: class extends Map {
    constructor() { super(); }
    snapshot() { return new Map(this); }
    put(key: string, value: string) { this.set(key, value); }
    remove(key: string) { this.delete(key); }
    override async clear() { super.clear(); }
  },
}));

const ANN = 'p_ann', BOB = 'p_bob', GM = 'gm_1';
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const wire = (body: BackupBody) => {
  const copy = JSON.parse(JSON.stringify(body)) as BackupBody;
  if (!validBackup(copy)) throw new Error('A message the other side would refuse: ' + JSON.stringify(body).slice(0, 200));
  return copy;
};
const until = async (what: string, done: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 3000; i++) {
    if (await done()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Never happened: ' + what);
};

/**
 * The GM's page with its folder, and Ann's seat on one device at a time. `delay`: how long a
 * message is on its way. `held`: while set, what the GM's page answers waits in `link.held`.
 */
function table(settings: BackupSettings = {}, wireOf: { delay?: number; held?: boolean } = {}) {
  const folder = memoryBackups();
  const link = {
    gm: true, here: undefined as Backup | undefined, sent: [] as BackupBody[], held: [] as (() => void)[],
    /** Bob's seat without a page: what the GM's page told it. */
    bob: undefined as BackupBody[] | undefined,
  };
  const carry = (deliver: () => void, answer = false) => {
    if (answer && wireOf.held) link.held.push(deliver);
    else if (wireOf.delay) setTimeout(deliver, wireOf.delay);
    else deliver();
  };
  const host = new BackupHost({
    folder,
    settings: () => (Object.keys(settings).length ? settings : undefined),
    member: id => (id === ANN && link.gm && !!link.here) || (id === BOB && !!link.bob),
    send: (id, body) => {
      const message = wire(body), to = link.here;
      if (id === BOB) link.bob!.push(message);
      else carry(() => to?.receive(GM, message), true);
      return true;
    },
  });
  /** One device of Ann's seat, with its own files. It forgets nothing while it lives. `slow`: how long its folder takes. */
  function device(files: Record<string, string> = {}, { saving = false, slow = 0 } = {}) {
    let clock = 10;
    const disk = new Map(Object.entries(files).map(([name, text]) => [name, { text, at: ++clock }]));
    const mode = { saving, ready: true };
    const folderTime = () => slow ? sleep(slow) : undefined;
    const backup: Backup = new Backup('room/ann', {
      gm: () => link.gm && link.here === backup ? GM : null,
      send: (_, body) => { link.sent.push(body); const message = wire(body); carry(() => host.receive(ANN, message)); return true; },
      ready: () => mode.ready,
      savingData: () => mode.saving,
      list: async () => {
        const listed = [...disk].map(([name, f]) => ({ name, bytes: new Blob([f.text]).size, at: f.at }));
        await folderTime();
        return listed;
      },
      read: async name => { await folderTime(); return new Blob([disk.get(name)!.text]); },
      save: async (name, blob) => {
        await folderTime();
        const free = disk.has(name) ? name.replace(/(\.\w+)$/, ' 2$1') : name;
        disk.set(free, { text: await blob.text(), at: ++clock });
        return free;
      },
      replace: async (name, blob) => { disk.set(name, { text: await blob.text(), at: ++clock }); },
      changed() {},
    });
    const texts = () => Object.fromEntries([...disk].map(([name, f]) => [name, f.text]));
    return {
      backup, disk, mode, texts,
      write(name: string, text: string) { disk.set(name, { text, at: ++clock }); },
      /** This device sits down at the table and looks at the backup. */
      sit() { link.here = backup; if (backup.flags.on) backup.backUpNow(); else backup.check(); },
      /** Sits down and waits until the backup holds every file of this device as it is now. */
      async done() {
        this.sit();
        await until('all backed up', async () => {
          if (!backup.status.startsWith('All your files') && !backup.status.startsWith('No files')) return false;
          for (const [name, f] of disk) if (await kept()[name]?.text() !== f.text) return false;
          return true;
        });
      },
    };
  }
  const kept = (area = '') => Object.fromEntries([...folder.files]
    .filter(([key]) => key.startsWith(`${ANN}/${area}/`) && !key.endsWith('backup-index.json'))
    .map(([key, f]) => [key.slice(`${ANN}/${area}/`.length), f.blob]));
  const text = async (area: string, name: string) => kept(area)[name]?.text();
  return { folder, host, link, device, kept, text, wire: wireOf };
}

async function seedBackup(folder: ReturnType<typeof memoryBackups>, count: number, bytes: number) {
  const blob = new Blob([new Uint8Array(bytes)]);
  const hash = await digest(blob);
  const files = [];
  for (let i = 0; i < count; i++) {
    const name = `Map ${i}.png`;
    files.push({ name, bytes, at: 1, hash, disk: await folder.write(ANN, '', name, blob) });
  }
  await folder.write(ANN, '', 'backup-index.json', new Blob([JSON.stringify({ files, previous: [], deleted: [] })]));
}

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('backup to the GM', () => {
  it('confirms only the matching version on the current device and verified connection', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one', 'Other.md': 'kept' });
    const row = { name: 'Sheet.md', at: ann.disk.get('Sheet.md')!.at, bytes: 3 };
    await ann.done();
    expect(ann.backup.isBackedUp(row)).toBe(true);
    expect(ann.backup.isBackedUp({ ...row, at: row.at + 1 })).toBe(false);
    expect(ann.backup.isBackedUp({ ...row, bytes: 4 })).toBe(false);
    ann.write(row.name, 'two');
    ann.backup.localChange(row.name);
    expect(ann.backup.isBackedUp(row)).toBe(false);
    expect(ann.backup.isBackedUp({ name: 'Other.md', at: ann.disk.get('Other.md')!.at, bytes: 4 })).toBe(true);
    await ann.done();
    const updated = { ...row, at: ann.disk.get(row.name)!.at };
    expect(ann.backup.isBackedUp(updated)).toBe(true);
    t.link.gm = false;
    expect(ann.backup.isBackedUp(updated)).toBe(false);
  });

  it('keeps recovery available with no files on this device', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    ann.disk.clear();
    ann.backup.localChange('Sheet.md');
    await ann.done();
    expect(ann.backup.summary).toBe('No files on this device.');
    expect(ann.backup.gone.map(file => file.name)).toEqual(['Sheet.md']);
    ann.backup.restore(ann.backup.gone[0]);
    await until('recovered', () => !ann.backup.busy);
    expect(ann.texts()).toEqual({ 'Sheet.md': 'one' });
  });

  it('updates restore capacity and recovery choices after a restore with uploads off', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'one' }).done();
    const laptop = t.device();
    laptop.backup.set(false);
    laptop.sit();
    await until('missing file', () => laptop.backup.missing.length === 1);
    laptop.backup.restoreAll();
    await until('restored', () => !laptop.backup.busy);
    expect(laptop.backup.restoreSlots).toBe(MAX_FILES - 1);
    expect(laptop.backup.missing).toEqual([]);
    expect(laptop.backup.confirmed).toBe(1);
    expect(laptop.backup.flags.on).toBe(false);
  });

  it('offers only the remaining files when recovery fails partway with uploads off', async () => {
    const t = table();
    await t.device({ 'A.md': 'one', 'B.md': 'two' }).done();
    const laptop = t.device();
    laptop.backup.set(false);
    laptop.sit();
    await until('two offered', () => laptop.backup.missing.length === 2);
    const read = t.folder.read.bind(t.folder);
    t.folder.read = async (seat, area, name) => {
      if (area === '' && name === 'B.md') throw new Error('Drive unavailable');
      return read(seat, area, name);
    };
    laptop.backup.restoreAll();
    await until('partial restore', () => !laptop.backup.busy);
    expect(laptop.backup.error).toBeTruthy();
    expect(laptop.backup.missing.map(f => f.name)).toEqual(['B.md']);
    t.folder.read = read;
    laptop.backup.restoreAll();
    await until('retry', () => !laptop.backup.busy);
    expect(laptop.texts()).toEqual({ 'A.md': 'one', 'B.md': 'two' });
    expect(laptop.backup.error).toBe('');
  });

  it('does not present a stale conflict when the local file was edited after comparison', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'remote' }).done();
    const laptop = t.device({ 'Sheet.md': 'local' });
    laptop.sit();
    await until('conflict', () => laptop.backup.conflicts.length === 1);
    laptop.write('Sheet.md', 'new edit');
    laptop.backup.localChange('Sheet.md');
    expect(laptop.backup.conflicts).toEqual([]);
  });

  it('copies a player’s files into the seat’s folder as ordinary files and says when', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': '# Ann', 'Map.png': 'pixels' });
    expect(ann.backup.covers).toBe(false);
    await ann.done();
    expect(Object.keys(t.kept()).sort()).toEqual(['Map.png', 'Sheet.md']);
    expect(await t.text('', 'Sheet.md')).toBe('# Ann');
    expect(ann.backup.covers).toBe(true);
    expect(ann.backup.limit).toEqual({ bytes: 100_000_000, files: MAX_FILES });
    const [seat] = await backupOverview(t.folder);
    expect(seat).toMatchObject({ seat: ANN, files: 2, bytes: 11 });
    expect(seat.last).toBeGreaterThan(0);
    ann.write('Sheet.md', 'edited');
    ann.backup.localChange('Sheet.md');
    expect(ann.backup.covers).toBe(false);
  });

  it('keeps one version from before the last change, and gives it back as a separate file', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    ann.write('Sheet.md', 'two');
    await ann.done();
    ann.write('Sheet.md', 'three');
    await ann.done();
    expect([await t.text('', 'Sheet.md'), await t.text('previous-versions', 'Sheet.md')]).toEqual(['three', 'two']);
    // The page knows the earlier version without asking again.
    expect(ann.backup.older.map(f => f.bytes)).toEqual([3]);
    ann.backup.restore(ann.backup.older[0]);
    await until('restored', () => 'Sheet 2.md' in ann.texts());
    expect(ann.texts()).toEqual({ 'Sheet.md': 'three', 'Sheet 2.md': 'two' });
  });

  it('sets a deleted file aside for 30 days, where it can be fetched back', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one', 'Old.md': 'gone soon' });
    await ann.done();
    ann.disk.delete('Old.md');
    ann.sit();
    await until('set aside', () => !('Old.md' in t.kept()) && ann.backup.gone.length === 1);
    expect(Object.keys(t.kept('deleted-files'))).toHaveLength(1);
    expect(ann.backup.missing).toEqual([]);
    ann.backup.restore(ann.backup.gone[0]);
    await until('fetched back', () => ann.texts()['Old.md'] === 'gone soon');
    await ann.done();
    expect(await t.text('', 'Old.md')).toBe('gone soon');
    // Deleted again, and a month passes: the backup lets it go.
    ann.disk.delete('Old.md');
    ann.sit();
    await until('set aside again', () => !('Old.md' in t.kept()));
    const later = Date.now() + KEEP_DELETED_MS + 1000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    ann.sit();
    await until('let go', () => Object.keys(t.kept('deleted-files')).length === 0);
    await until('no longer offered', () => ann.backup.gone.length === 0);
  });

  it('backs up and restores a 10 MB Markdown note byte for byte', async () => {
    const t = table();
    const text = 'α'.repeat(5_000_000);
    await t.device({ 'Book.md': text }).done();
    const phone = t.device();
    phone.sit();
    await until('listed', () => phone.backup.missing.length === 1);
    phone.backup.restoreAll();
    await until('restored', () => !!phone.texts()['Book.md']);
    expect(phone.texts()['Book.md']).toBe(text);
  }, 15_000);

  it('offers a new device everything, and changes nothing there or in the backup before the player says so', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'one', 'Map.png': 'pixels' }).done();
    const phone = t.device({ 'Phone.md': 'typed on the phone' });
    t.link.sent.length = 0;
    phone.sit();
    await until('offered', () => phone.backup.missing.length === 2);
    await until('its own file went up', () => 'Phone.md' in t.kept());
    expect(t.link.sent.some(m => m.op === 'drop')).toBe(false);
    expect(Object.keys(phone.texts())).toEqual(['Phone.md']);
    phone.backup.restoreAll();
    await until('all restored', () => Object.keys(phone.texts()).length === 3);
    expect(phone.texts()).toMatchObject({ 'Sheet.md': 'one', 'Map.png': 'pixels' });
    await phone.done();
    expect(phone.backup.missing).toEqual([]);
    expect(Object.keys(t.kept()).sort()).toEqual(['Map.png', 'Phone.md', 'Sheet.md']);
  });

  it('never decides between two different versions by itself', async () => {
    const t = table();
    const laptop = t.device({ 'Sheet.md': 'start' });
    await laptop.done();
    const phone = t.device();
    phone.sit();
    await until('offered', () => phone.backup.missing.length === 1);
    phone.backup.restoreAll();
    await until('restored', () => phone.texts()['Sheet.md'] === 'start');
    phone.write('Sheet.md', 'from the phone');
    await phone.done();
    laptop.write('Sheet.md', 'from the laptop');
    laptop.sit();
    await until('asked', () => laptop.backup.conflicts.length === 1);
    expect(laptop.backup.status).toMatch(/differs from the backup/);
    expect([laptop.texts()['Sheet.md'], await t.text('', 'Sheet.md')]).toEqual(['from the laptop', 'from the phone']);
    const [{ mine, theirs }] = laptop.backup.conflicts;
    expect([mine.name, theirs.name, mine.hash === theirs.hash]).toEqual(['Sheet.md', 'Sheet.md', false]);

    // Keep both: the backup's version arrives under another name, and mine goes up.
    await laptop.backup.keep('Sheet.md', 'both');
    await until('both kept', () => laptop.texts()['Sheet 2.md'] === 'from the phone');
    await laptop.done();
    expect([await t.text('', 'Sheet.md'), await t.text('', 'Sheet 2.md')]).toEqual(['from the laptop', 'from the phone']);

    // Keep the other: the phone, now behind, takes the backup's version.
    phone.write('Sheet.md', 'phone again');
    phone.sit();
    await until('asked on the phone', () => phone.backup.conflicts.length === 1);
    await phone.backup.keep('Sheet.md', 'theirs');
    await until('replaced', () => phone.texts()['Sheet.md'] === 'from the laptop');
    expect(phone.backup.conflicts).toEqual([]);

    // Keep mine: the backup takes this device's version and keeps the other as the earlier one.
    laptop.write('Sheet.md', 'laptop wins');
    await laptop.done();
    phone.write('Sheet.md', 'phone wins');
    phone.sit();
    await until('asked once more', () => phone.backup.conflicts.length === 1);
    expect(phone.backup.conflicts[0].theirs.bytes).toBe('laptop wins'.length);
    await phone.backup.keep('Sheet.md', 'mine');
    await phone.done();
    expect([await t.text('', 'Sheet.md'), await t.text('previous-versions', 'Sheet.md')]).toEqual(['phone wins', 'laptop wins']);
  });

  it('keeps the backup when the player moves their files to another, empty place', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    // Another folder is chosen: nothing is in it yet. Nothing was deleted by the player.
    ann.disk.clear();
    vi.spyOn(LocalData.prototype, 'clear').mockRejectedValueOnce(new Error('disk busy'));
    ann.backup.useLocation('empty', true);
    t.link.sent.length = 0;
    ann.sit();
    await until('offered back', () => ann.backup.missing.length === 1);
    expect(t.link.sent.some(m => m.op === 'drop')).toBe(false);
    expect(await t.text('', 'Sheet.md')).toBe('one');
    expect(Object.keys(t.kept('deleted-files'))).toEqual([]);
  });

  it('names a file whose name the backup has in other capital letters, and leaves the backup as it is', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'one' }).done();
    const phone = t.device({ 'sheet.md': 'typed on the phone' });
    phone.sit();
    await until('named', () => phone.backup.refused.has('sheet.md'));
    await until('said', () => phone.backup.status.includes('other capital letters: sheet.md'));
    expect(Object.keys(t.kept())).toEqual(['Sheet.md']);
    expect(await t.text('', 'Sheet.md')).toBe('one');
    expect(phone.texts()).toEqual({ 'sheet.md': 'typed on the phone' });
    t.link.sent.length = 0;
    phone.backup.tick(Date.now() + 16_000);
    await sleep(10);
    expect(t.link.sent).toEqual([]);
  });

  it('refuses a file over the storage allowance and retries when the GM increases it', async () => {
    const settings = { megabytes: 50 };
    const t = table(settings);
    await seedBackup(t.folder, 16, 3_125_000);
    const ann = t.device({ 'New.md': 'note' });
    ann.sit();
    await until('full', () => ann.backup.status.startsWith('The backup is full.'));
    expect(ann.backup.status).toBe('The backup is full. Not backed up: New.md');
    expect(t.kept()['New.md']).toBeUndefined();
    expect(ann.backup.covers).toBe(false);
    settings.megabytes = 250;
    await ann.done();
    expect(ann.backup.limit).toEqual({ bytes: 250_000_000, files: MAX_FILES });
  });

  it('allows the 500th file and edits at the cap, even in a game with an old 100-file setting', async () => {
    const t = table(cleanBackupSettings({ files: 100 }));
    await seedBackup(t.folder, 499, 1);
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    ann.write('New.md', 'extra');
    ann.write('Sheet.md', 'two');
    ann.sit();
    await until('full', () => ann.backup.status.startsWith('The backup is full.'));
    expect([...ann.backup.refused.keys()]).toEqual(['New.md']);
    expect(Object.keys(t.kept())).toHaveLength(500);
    expect(await t.text('', 'Sheet.md')).toBe('two');
  });

  it('refuses new backups when the GM takes none, and still gives back what it has', async () => {
    const settings: BackupSettings = {};
    const t = table(settings);
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    settings.off = true;
    ann.write('Sheet.md', 'two');
    ann.write('New.md', 'new');
    ann.sit();
    await until('told', () => ann.backup.off && ann.backup.status === 'The GM takes no backups in this game.');
    expect(Object.keys(t.kept())).toEqual(['Sheet.md']);
    expect(await t.text('', 'Sheet.md')).toBe('one');
    expect(ann.backup.conflicts.map(c => c.name)).toEqual(['Sheet.md']);
    const fresh = t.device();
    fresh.sit();
    await until('offered', () => fresh.backup.missing.length === 1);
    fresh.backup.restoreAll();
    await until('restored', () => fresh.texts()['Sheet.md'] === 'one');
    delete settings.off;
    await ann.done();
    expect(await t.text('', 'New.md')).toBe('new');
  });

  it('sends nothing up in Low bandwidth mode until Back up now, but shows what the backup has', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'one' }).done();
    const phone = t.device({ 'Phone.md': 'typed' }, { saving: true });
    t.link.here = phone.backup;
    phone.backup.tick();
    await until('listed', () => phone.backup.missing.length === 1);
    await until('waits', () => /1 change waits\. Low bandwidth mode/.test(phone.backup.status));
    expect(phone.backup.paused).toBe(true);
    expect('Phone.md' in t.kept()).toBe(false);
    // Fetching back is the player's own action: it runs in this mode too.
    phone.backup.restoreAll();
    await until('restored', () => phone.texts()['Sheet.md'] === 'one');
    phone.backup.backUpNow();
    await until('backed up', () => 'Phone.md' in t.kept() && phone.backup.status.startsWith('All your files'));
    expect(phone.backup.paused).toBe(true);
  });

  it('listens only to the GM, and the GM’s page only to a seat of the game', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    const fake = { name: 'Evil.md', at: 1, bytes: 1, hash: 'a'.repeat(64) };
    ann.backup.receive('p_bob', { call: crypto.randomUUID(), op: 'index', i: 0, files: [fake] });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(ann.backup.missing).toEqual([]);
    t.host.receive('p_bob', { call: crypto.randomUUID(), op: 'put', file: fake, token: 'x'.repeat(36) });
    t.host.receive('guest', { call: crypto.randomUUID(), op: 'probe' });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(await t.folder.seats()).toEqual([ANN]);
    // Without the GM at the table nothing is sent, and the page says why.
    t.link.gm = false;
    t.link.sent.length = 0;
    ann.write('Sheet.md', 'two');
    ann.backup.backUpNow();
    await until('waits for the GM', () => ann.backup.status === 'Waiting for GM.');
    expect(t.link.sent).toEqual([]);
  });

  it('keeps one seat’s backup out of reach of another seat', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    const sheet = { name: 'Sheet.md', bytes: 3, at: 11, hash: await digest(new Blob(['one'])) };
    const bob = t.link.bob = [];
    t.host.receive(BOB, { call: crypto.randomUUID(), op: 'probe' });
    t.host.receive(BOB, { op: 'request', file: sheet, call: 'r'.repeat(36) });
    t.host.receive(BOB, { call: crypto.randomUUID(), op: 'drop', name: 'Sheet.md', base: sheet.hash });
    await until('answered', () => bob.length === 3);
    // Bob sees an empty backup, gets no file, and his deletion finds nothing.
    expect(bob).toEqual([
      expect.objectContaining({ op: 'index', files: [] }),
      { op: 'no', why: 'failed', name: 'Sheet.md', call: 'r'.repeat(36) },
      expect.objectContaining({ op: 'index', files: [] }),
    ]);
    expect(await t.text('', 'Sheet.md')).toBe('one');
    expect(Object.keys(t.kept('deleted-files'))).toEqual([]);
  });

  it('never takes a file for deleted that is on the device', async () => {
    // A listing that was on its way when the page started over (Low bandwidth mode switched off).
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one', 'Map.png': 'pixels' }, { slow: 20 });
    await ann.done();
    t.wire.held = true;
    ann.backup.backUpNow();
    await until('an answer is on its way', () => t.link.held.length > 0);
    ann.backup.reset();
    ann.backup.tick();
    t.link.sent.length = 0;
    t.wire.held = false;
    for (const deliver of t.link.held.splice(0)) deliver();
    await sleep(300);
    // A backed up note that grew past the size the backup takes: named, and the backup keeps what it has.
    ann.write('Sheet.md', 'x'.repeat(10_000_001));
    ann.sit();
    await until('named', () => ann.backup.skipped.includes('Sheet.md') && ann.backup.status === '1 of 2 files backed up.');
    expect(t.link.sent.some(m => m.op === 'drop')).toBe(false);
    expect(Object.keys(t.kept()).sort()).toEqual(['Map.png', 'Sheet.md']);
    expect(ann.backup.missing).toEqual([]);
  });

  it('restores everything on a new device without setting any of it aside', async () => {
    const t = table({}, { delay: 5 });
    const names = Array.from({ length: 12 }, (_, i) => `Note ${String(i).padStart(2, '0')}.md`);
    const laptop = t.device(Object.fromEntries(names.map(name => [name, 'first ' + name])));
    await laptop.done();
    for (const name of names) laptop.write(name, 'second ' + name);
    await laptop.done();
    const phone = t.device({}, { slow: 2 });
    // The page looks at its files all the time, also in the middle of a restore.
    const looking = setInterval(() => phone.backup.tick(), 20);
    try {
      t.link.sent.length = 0;
      phone.sit();
      await until('offered', () => phone.backup.missing.length === 12);
      phone.backup.restoreAll();
      await until('restored', () => Object.keys(phone.texts()).length === 12);
      await until('settled', () => phone.backup.status.startsWith('All your files') && !phone.backup.busy);
      await sleep(300);
    } finally {
      clearInterval(looking);
    }
    expect(t.link.sent.filter(m => m.op === 'drop' || m.op === 'put')).toEqual([]);
    expect(Object.keys(t.kept('previous-versions'))).toHaveLength(12);
    expect(Object.keys(t.kept('deleted-files'))).toEqual([]);
  }, 30_000);

  it('carries out a deletion made in Low bandwidth mode once the player says Back up now', async () => {
    const t = table();
    const ann = t.device({ 'Old.md': 'text' });
    await ann.done();
    // Deleted and fetched back once before: the backup already holds a deleted copy of this very version.
    ann.disk.delete('Old.md');
    ann.sit();
    await until('set aside', () => !('Old.md' in t.kept()) && ann.backup.gone.length === 1);
    ann.backup.restore(ann.backup.gone[0]);
    await until('back', () => ann.texts()['Old.md'] === 'text');
    await ann.done();
    ann.mode.saving = true;
    ann.backup.reset();
    ann.disk.delete('Old.md');
    ann.backup.tick();
    await until('waits', () => ann.backup.status.includes('Low bandwidth mode'));
    expect('Old.md' in t.kept()).toBe(true);
    ann.backup.backUpNow();
    await until('set aside again', () => !('Old.md' in t.kept()));
    expect(ann.backup.missing).toEqual([]);
  });

  it('sends a long listing page by page as the connection has room', async () => {
    const folder = memoryBackups();
    await seedBackup(folder, 60, 1);
    // A connection that takes one page, then is full for a while.
    let room = 1;
    const got: BackupBody[] = [];
    const draining = setInterval(() => { room = 1; }, 50);
    const host = new BackupHost({
      folder, settings: () => undefined, member: () => true,
      send: (_, body) => room-- > 0 && got.push(wire(body)) > 0,
    });
    try {
      host.receive(ANN, { call: crypto.randomUUID(), op: 'probe' });
      await until('all pages', () => got.some(m => m.op === 'index' && !m.more));
    } finally {
      clearInterval(draining);
      host.stop();
    }
    expect(got.map(m => m.op === 'index' && [m.i, m.files.length])).toEqual([[0, 25], [1, 25], [2, 10]]);
  }, 20_000);

  it('takes the folder as it is when the GM changed it by hand', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one', 'Map.png': 'pixels' });
    await ann.done();
    // The GM edits one backed up file and removes another, outside the app.
    await t.folder.write(ANN, '', 'Sheet.md', new Blob(['edited by the GM']));
    await t.folder.remove(ANN, '', 'Map.png');
    ann.sit();
    // The removed file goes up again. The edited one is a difference the player decides about.
    await until('asked', () => ann.backup.conflicts.length === 1);
    await until('copied again', () => 'Map.png' in t.kept());
    expect(ann.texts()['Sheet.md']).toBe('one');
    expect(await t.text('', 'Sheet.md')).toBe('edited by the GM');
  });

  it('refuses malformed messages and settings that the app does not offer', () => {
    const file = { name: 'Notes.md', at: 1, bytes: 3, hash: '0'.repeat(64) };
    const id = 'x'.repeat(36);
    for (const f of [{ ...file, name: '../Notes.md' }, { ...file, name: 'settings.json' }, { ...file, bytes: 20_000_000 },
      { ...file, extra: 1 }, { ...file, hash: 'short' }, { ...file, state: 'gone' }, { ...file, state: 'new' }]) {
      expect(validBackup({ call: crypto.randomUUID(), op: 'index', i: 0, files: [f as never] })).toBe(false);
    }
    expect(validBackup({ call: crypto.randomUUID(), op: 'index', i: 0, files: [file, { ...file, state: 'old' }, { ...file, state: 'gone', since: 5 }] })).toBe(true);
    expect(validBackup({ call: crypto.randomUUID(), op: 'index', i: 0, files: Array(26).fill(file) })).toBe(false);
    expect(validBackup({ call: crypto.randomUUID(), op: 'drop', name: 'backup-index.json', base: file.hash })).toBe(false);
    expect(validBackup({ call: crypto.randomUUID(), op: 'put', file, token: id, base: 'nope' })).toBe(false);
    expect(validBackup({ call: crypto.randomUUID(), op: 'no', why: 'because' as never })).toBe(false);
    expect(validBackup({ op: 'probe' } as BackupBody)).toBe(false);
    expect(validBackup({ op: 'request', file, call: id, state: 'gone' })).toBe(true);
    expect(validBackup({ op: 'steal' } as never)).toBe(false);
    expect(cleanBackupSettings({ off: true, megabytes: 250, files: 500 })).toEqual({ off: true, megabytes: 250 });
    expect(cleanBackupSettings({ off: 'yes', megabytes: 1e9, files: -1 })).toBeUndefined();
    expect(backupLimit({ megabytes: 250 })).toEqual({ bytes: 250_000_000, files: MAX_FILES });
  });
});

describe('backup privacy and recovery', () => {
  it('a waiting tab cannot undo an opt-out when it takes the seat', async () => {
    const t = table();
    const first = t.device(), next = t.device({ 'Private.md': 'private' });
    first.backup.set(false);
    t.link.here = next.backup;
    next.backup.tick();
    await sleep(20);
    expect(next.backup.flags.on).toBe(false);
    expect(t.link.sent).toEqual([]);
    expect(backupChoice('room/ann').choice.on).toBe(false);
  });

  it('a stale upload cannot rewrite consent after the last block was sent', async () => {
    const t = table({}, { delay: 10 });
    const ann = t.device({ 'A.md': 'one', 'B.md': 'private' });
    ann.sit();
    await until('first file sent', () => t.link.sent.some(m => m.op === 'data'));
    localStorage.setItem('table.backup.room/ann', '{"on":false}');
    await until('first arrived', () => !!t.kept()['A.md']);
    await sleep(50);
    expect(t.kept()['B.md']).toBeUndefined();
    expect(ann.backup.flags.on).toBe(false);
    expect(t.link.sent.filter(m => m.op === 'put')).toHaveLength(1);
  });

  it('keeps confirmation dates per location, separate from consent', async () => {
    const t = table();
    const ann = t.device({ 'A.md': 'one' });
    ann.backup.useLocation('one', true);
    await ann.done();
    const restored = t.device().backup;
    restored.useLocation('one', false);
    expect(restored.flags.last).toBeGreaterThan(0);
    restored.useLocation('two', false);
    expect(restored.flags.last).toBeUndefined();
    expect(localStorage.getItem('table.backup.room/ann')).toBeNull();
  });

  it('rejects a cancelled listing even when a new probe is pending', async () => {
    const t = table(), ann = t.device({ 'A.md': 'one' });
    await ann.done();
    t.wire.held = true;
    ann.sit();
    await until('first probe', () => t.link.held.length === 1);
    ann.backup.reset();
    await t.folder.remove(ANN, '', 'A.md');
    ann.sit();
    await until('second probe', () => t.link.held.length === 2);
    t.link.held.shift()!();
    await sleep(10);
    expect(ann.backup.covers).toBe(false);
    t.wire.held = false;
    t.link.held.shift()!();
    await until('new acknowledgement', () => ann.backup.covers);
    expect(await t.text('', 'A.md')).toBe('one');
  });

  it('does not rotate an external edit into history with the wrong hash', async () => {
    const t = table({}, { delay: 10 }), ann = t.device({ 'A.md': 'first' });
    await ann.done();
    ann.write('A.md', 'next');
    t.link.sent.length = 0;
    ann.sit();
    await until('overlap', () => t.link.sent.some(m => m.op === 'data'));
    await t.folder.write(ANN, '', 'A.md', new Blob(['other']));
    await sleep(90);
    expect(await t.text('', 'A.md')).toBe('other');
    expect(t.kept('previous-versions')).toEqual({});
    ann.backup.tick();
    await until('conflict', () => ann.backup.conflicts.length === 1);
  });

  it.each(['replace', 'delete'])('protects an external edit during the final %s', async operation => {
    const t = table(), ann = t.device({ 'A.md': 'first' });
    await ann.done();
    const write = t.folder.write;
    t.folder.write = async (seat, area, name, blob) => {
      const result = await write(seat, area, name, blob);
      if (name === 'backup-index.json') {
        t.folder.write = write;
        await write(ANN, '', 'A.md', new Blob(['other']));
      }
      return result;
    };
    if (operation === 'delete') ann.disk.clear();
    else ann.write('A.md', 'next');
    ann.sit();
    await until('staged', () => t.folder.write === write);
    ann.sit();
    await until('rechecked', () => !!(ann.backup.missing.length || ann.backup.conflicts.length));
    expect(await t.text('', 'A.md')).toBe('other');
    expect(t.kept('deleted-files')).toEqual({});
  });

  it('keeps the staged deletion if the GM original has already disappeared', async () => {
    const t = table(), ann = t.device({ 'A.md': 'first' });
    await ann.done();
    const write = t.folder.write;
    t.folder.write = async (seat, area, name, blob) => {
      const result = await write(seat, area, name, blob);
      if (name === 'backup-index.json') await t.folder.remove(ANN, '', 'A.md');
      return result;
    };
    ann.disk.clear();
    ann.sit();
    await until('recoverable', () => ann.backup.gone.length === 1);
    ann.backup.restore(ann.backup.gone[0]);
    await until('recovered', () => !ann.backup.busy);
    expect(ann.texts()['A.md']).toBe('first');
  });

  it('a stale disk timestamp cannot keep blocking the next upload', async () => {
    const t = table(), ann = t.device({ 'A.md': 'first' });
    await ann.done();
    t.folder.files.get(ANN + '//A.md')!.blob = new Blob(['other']);
    ann.write('A.md', 'next');
    ann.write('B.md', 'later');
    ann.sit();
    await sleep(20);
    ann.sit();
    await until('second file', () => !!t.kept()['B.md']);
    expect(ann.backup.conflicts.map(c => c.name)).toEqual(['A.md']);
  });

  it('a save-only click cannot become permission to replace the GM copy', async () => {
    const t = table();
    await t.device({ 'A.md': 'original' }).done();
    const ann = t.device({ 'A.md': 'mine' });
    ann.backup.set(false);
    ann.sit();
    await until('listed', () => !!ann.backup.conflicts.length);
    ann.backup.keep('A.md', 'both');
    localStorage.setItem('table.backup.room/ann', '{"on":true}');
    await until('copied', () => !ann.backup.busy);
    ann.sit();
    await until('choice still needed', () => ann.backup.covers || !!ann.backup.conflicts.length);
    expect(await t.text('', 'A.md')).toBe('original');
    expect(ann.texts()['A 2.md']).toBe('original');
  });

  it('keeps a partial restore visible after the GM reconnects', async () => {
    const t = table();
    await t.device({ 'A.md': 'one', 'B.md': 'two' }).done();
    const ann = t.device();
    ann.sit();
    await until('listed', () => ann.backup.missing.length === 2);
    t.wire.delay = 10;
    ann.backup.restoreAll();
    await until('first file', () => ann.disk.size === 1);
    t.link.gm = false;
    ann.backup.tick();
    t.link.gm = true;
    ann.backup.tick();
    await until('one left', () => ann.backup.missing.length === 1);
    expect(ann.backup.error).toContain('interrupted');
    expect(ann.backup.covers).toBe(false);
    ann.backup.restoreAll();
    await until('all recovered', () => !ann.backup.busy);
    expect(ann.backup.error).toBe('');
    expect(ann.disk.size).toBe(2);
  });

  it('scans the GM folder once per listing, including restore all', async () => {
    const t = table();
    const list = vi.spyOn(t.folder, 'list');
    await t.device({ 'A.md': 'one', 'B.md': 'two' }).done();
    expect(list).toHaveBeenCalledTimes(1);
    const phone = t.device();
    phone.sit();
    await until('listed', () => phone.backup.missing.length === 2);
    phone.backup.restoreAll();
    await until('restored', () => phone.disk.size === 2);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('respects legacy opt-outs and unreadable preferences before any upload', async () => {
    const t = table();
    localStorage.setItem('table.sync.room/ann', JSON.stringify({ mine: false }));
    const ann = t.device({ 'Secret.md': 'private' });
    expect(ann.backup.flags.on).toBe(false);
    t.link.here = ann.backup;
    ann.backup.tick();
    expect(t.link.sent).toEqual([]);
    ann.backup.set(true);
    await until('opted in', () => ann.backup.covers);
    expect(backupChoice('room/ann').choice.on).toBe(true);
    for (const raw of ['{', 'null', '{}', '{"on":1}']) {
      localStorage.setItem('table.backup.room/ann', raw);
      expect(backupChoice('room/ann').choice.on).toBe(false);
    }
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(backupChoice('room/ann').choice.on).toBe(false);
  });

  it('keeps the failed opt-out warning through a restore and a connection reset', async () => {
    const t = table();
    await t.device({ 'A.md': 'safe' }).done();
    const ann = t.device();
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    ann.backup.set(false);
    ann.sit();
    await until('listed', () => !!ann.backup.missing.length);
    ann.backup.restoreAll();
    await until('restored', () => !ann.backup.busy);
    expect(ann.backup.error).toContain('Uploads may resume');
    ann.backup.reset();
    expect(ann.backup.error).toContain('Uploads may resume');
    expect(ann.backup.flags.on).toBe(false);
  });

  it('rehashes known writes even on a filesystem with coarse timestamps', async () => {
    const t = table();
    const ann = t.device({ 'A.md': 'first' });
    await ann.done();
    ann.disk.get('A.md')!.text = 'other';
    ann.backup.localChange('A.md');
    await ann.done();
    expect(await t.text('', 'A.md')).toBe('other');
  });

  it('queues an explicit conflict choice while another upload is finishing', async () => {
    const t = table({}, { delay: 5 });
    await t.device({ 'A.md': 'theirs' }).done();
    const ann = t.device({ 'A.md': 'mine', 'B.md': 'uploading' });
    t.link.sent.length = 0;
    ann.sit();
    await until('in flight', () => t.link.sent.some(m => m.op === 'data'));
    ann.backup.keep('A.md', 'mine');
    await until('choice applied without another click', () => ann.backup.covers);
    expect(await t.text('', 'A.md')).toBe('mine');
    expect(await t.text('', 'B.md')).toBe('uploading');
  });

  it('keeps a receipt for the first edit when a second edit lands during upload', async () => {
    const t = table({}, { delay: 10 });
    const ann = t.device({ 'A.md': 'first' });
    ann.sit();
    await until('in flight', () => t.link.sent.some(m => m.op === 'data'));
    ann.write('A.md', 'second');
    ann.backup.localChange('A.md');
    ann.backup.backUpNow();
    await until('compared again', () => ann.backup.covers || !!ann.backup.conflicts.length);
    expect(ann.backup.conflicts).toEqual([]);
    expect(await t.text('', 'A.md')).toBe('second');
    expect(await t.text('previous-versions', 'A.md')).toBe('first');
  });

  it.each(['removed', 'edited'])('cannot approve a local version that was already %s', async change => {
    const t = table();
    await t.device({ 'A.md': 'GM version' }).done();
    const ann = t.device({ 'A.md': 'shown' });
    ann.sit();
    await until('conflict', () => !!ann.backup.conflicts.length);
    if (change === 'removed') ann.disk.clear();
    else ann.write('A.md', 'new edit');
    t.link.sent.length = 0;
    ann.backup.keep('A.md', 'mine');
    await until('rechecked', () => !!ann.backup.missing.length || ann.backup.conflicts[0]?.mine.bytes === 8 || !!t.link.sent.find(m => m.op === 'drop' || m.op === 'put'));
    expect(t.link.sent.every(m => m.op === 'probe')).toBe(true);
    expect(await t.text('', 'A.md')).toBe('GM version');
  });

  it('saving a separate GM copy while off never authorizes replacing the original on re-enable', async () => {
    const t = table();
    const ann = t.device({ 'A.md': 'original' });
    await ann.done();
    ann.backup.set(false);
    ann.write('A.md', 'local edit');
    ann.backup.check();
    await until('conflict', () => ann.backup.conflicts.length === 1);
    await ann.backup.keep('A.md', 'both');
    await until('copy', () => !ann.backup.busy);
    expect(ann.texts()).toEqual({ 'A.md': 'local edit', 'A 2.md': 'original' });
    ann.backup.set(true);
    await until('compared again', () => ann.backup.covers || !!ann.backup.conflicts.length);
    expect(ann.backup.conflicts.map(c => c.name)).toEqual(['A.md']);
    expect(await t.text('', 'A.md')).toBe('original');
  });

  it('checks once while off and never overrides Low bandwidth when the GM changes policy', async () => {
    const settings: BackupSettings = { off: true };
    const t = table(settings);
    const ann = t.device({ 'A.md': 'private' }, { saving: true });
    t.link.here = ann.backup;
    ann.backup.tick();
    await until('disabled by GM', () => ann.backup.off);
    delete settings.off;
    ann.backup.check();
    await until('checked again', () => !ann.backup.off);
    expect(t.link.sent.map(m => m.op)).toEqual(['probe', 'probe']);
    ann.backup.set(false);
    ann.backup.check();
    await until('one-off check', () => ann.backup.status.includes('No current files'));
    ann.backup.tick(Date.now() + 60_000);
    await sleep(10);
    expect(t.link.sent.map(m => m.op)).toEqual(['probe', 'probe', 'probe']);
  });

  it('honors the GM turning off backup while a file is in flight', async () => {
    const settings: BackupSettings = {};
    const t = table(settings, { delay: 10 });
    const ann = t.device({ 'A.md': 'hello' });
    ann.sit();
    await until('upload', () => t.link.sent.some(m => m.op === 'data'));
    settings.off = true;
    await until('refused', () => ann.backup.off);
    expect(t.kept()).toEqual({});
  });

  it('reads the location history once for a batch of uploads', async () => {
    const ann = table().device(Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + '.md', 'a'])));
    const reads = vi.spyOn(LocalData.prototype, 'snapshot');
    await ann.done();
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('restores on request with backup off and sends neither private files nor deletions', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'recover', 'Keep.md': 'keep' });
    await ann.done();
    ann.backup.set(false);
    ann.disk.clear();
    ann.write('Private.md', 'on this device only');
    t.link.sent.length = 0;
    ann.backup.check();
    await until('listed', () => ann.backup.missing.length === 2);
    ann.backup.restoreAll();
    await until('restored', () => !ann.backup.busy);
    expect(ann.texts()).toMatchObject({ 'Sheet.md': 'recover', 'Keep.md': 'keep' });
    expect(ann.backup.flags.on).toBe(false);
    expect(t.link.sent.some(m => m.op === 'put' || m.op === 'data' || m.op === 'drop')).toBe(false);
  });

  it('never counts empty or skipped-only backups as complete', async () => {
    const ann = table().device();
    await ann.done();
    expect(ann.backup.flags.last).toBeUndefined();
    ann.write('Large.md', 'x'.repeat(10_000_001));
    ann.sit();
    await until('skipped', () => ann.backup.status === '0 of 1 files backed up.');
    expect(ann.backup.flags.last).toBeUndefined();
    expect(ann.backup.covers).toBe(false);
  });

  it('continues past a broken file, retries it and clears the error after success', async () => {
    const t = table();
    const write = t.folder.write;
    t.folder.write = async (seat, area, name, blob) => {
      if (name === 'A.md') throw new Error('locked');
      return write(seat, area, name, blob);
    };
    const ann = t.device({ 'A.md': 'locked', 'B.md': 'fine' });
    ann.sit();
    await until('partial', () => ann.backup.confirmed === 1);
    expect(await t.text('', 'B.md')).toBe('fine');
    expect(ann.backup.isBackedUp({ name: 'B.md', at: ann.disk.get('B.md')!.at, bytes: 4 })).toBe(true);
    expect(ann.backup.isBackedUp({ name: 'A.md', at: ann.disk.get('A.md')!.at, bytes: 6 })).toBe(false);
    expect(ann.backup.error).toContain('A.md');
    expect(ann.backup.flags.last).toBeUndefined();
    t.folder.write = write;
    ann.backup.tick(Date.now() + 16_000);
    await until('retried', () => ann.backup.covers);
    expect(ann.backup.error).toBe('');
  });

  it('keeps the original recoverable if deletion fails to update the index', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'recover' });
    await ann.done();
    const write = t.folder.write;
    t.folder.write = async (seat, area, name, blob) => {
      if (name === 'backup-index.json') throw new Error('full');
      return write(seat, area, name, blob);
    };
    ann.disk.clear();
    ann.sit();
    await until('failed', () => !!ann.backup.error);
    t.folder.write = write;
    const phone = t.device();
    phone.sit();
    await until('recoverable', () => phone.backup.missing.length === 1);
    expect(await t.text('', 'Sheet.md')).toBe('recover');
    expect(t.kept('deleted-files')).toEqual({});
  });

  it.each(['missing', 'damaged'])('protects files when the index is %s', async state => {
    const t = table();
    await t.device({ 'Sheet.md': 'original' }).done();
    if (state === 'missing') await t.folder.remove(ANN, '', 'backup-index.json');
    else await t.folder.write(ANN, '', 'backup-index.json', new Blob(['{']));
    const phone = t.device({ 'Sheet.md': 'different' });
    phone.sit();
    await until('refused', () => !!phone.backup.error);
    expect(await t.text('', 'Sheet.md')).toBe('original');
  });

  it('finishes interrupted recovery and preserves edits made during a transfer', async () => {
    const t = table();
    await t.device({ 'Sheet.md': 'GM version' }).done();
    const phone = t.device();
    phone.sit();
    await until('listed', () => phone.backup.missing.length === 1);
    t.wire.delay = 5;
    phone.backup.restoreAll();
    phone.mode.ready = false;
    await until('interrupted', () => !phone.backup.busy);
    expect(phone.backup.error).toContain('interrupted');
    phone.mode.ready = true;
    phone.backup.tick();
    await until('automatic check', () => phone.backup.status.includes('No files'));
    expect(phone.backup.error).toContain('interrupted');
    phone.write('Sheet.md', 'local');
    phone.sit();
    await until('conflict', () => phone.backup.conflicts.length === 1);
    await phone.backup.keep('Sheet.md', 'theirs');
    phone.write('Sheet.md', 'later edit');
    await until('finished', () => !phone.backup.busy);
    expect(phone.texts()['Sheet.md']).toBe('later edit');
    expect(phone.backup.error).toContain('changed');
  });

  it('fits a backup larger than 100 files on a fresh device', async () => {
    const t = table();
    await t.device(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i + '.md', 'note']))).done();
    const host = new FilesHost(memoryDisk());
    const files = new FileWorkspace(() => ({ host, who: ANN, gm: false }), () => {});
    const phone = new Backup('new', {
      gm: () => GM, send: (_, body) => { t.host.receive(ANN, wire(body)); return true; },
      ready: () => true, savingData: () => false, list: () => files.fileList(),
      read: async n => (await files.fileRead(n)).blob, save: async (n, b) => (await files.saveCopy(n, b)).name,
      replace: async (n, b, base) => { await files.fileReplace(n, b, base); }, changed() {},
    });
    t.link.here = phone;
    phone.tick();
    await until('listed', () => phone.missing.length === 101);
    expect(phone.restoreSlots).toBe(MAX_FILES);
    phone.restoreAll();
    await until('restored', () => !phone.busy);
    expect(await files.fileList()).toHaveLength(101);
    expect(phone.error).toBe('');
  });
});
