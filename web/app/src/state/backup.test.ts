import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Backup, BackupHost, KEEP_DELETED_MS, backupLimit, backupOverview, cleanBackupSettings, validBackup,
  type BackupBody, type BackupSettings,
} from './backup';
import { memoryBackups } from './backupFolder';

vi.mock('./localData', () => ({
  LocalData: class extends Map {
    constructor() { super(); }
    put(key: string, value: string) { this.set(key, value); }
    remove(key: string) { this.delete(key); }
    override async clear() { super.clear(); }
  },
}));

const ANN = 'p_ann', GM = 'gm_1';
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

/** The GM's page with its folder, and Ann's seat on one device at a time. */
function table(settings: BackupSettings = {}) {
  const folder = memoryBackups();
  const link = { gm: true, here: undefined as Backup | undefined, sent: [] as BackupBody[] };
  const host = new BackupHost({
    folder,
    settings: () => (Object.keys(settings).length ? settings : undefined),
    member: id => id === ANN && link.gm && !!link.here,
    send: (_, body) => { link.here?.receive(GM, wire(body)); return true; },
  });
  /** One device of Ann's seat, with its own files. It forgets nothing while it lives. */
  function device(files: Record<string, string> = {}, saving = false) {
    let clock = 10;
    const disk = new Map(Object.entries(files).map(([name, text]) => [name, { text, at: ++clock }]));
    const mode = { saving };
    const backup: Backup = new Backup('room/ann', {
      gm: () => link.gm && link.here === backup ? GM : null,
      send: (_, body) => { link.sent.push(body); host.receive(ANN, wire(body)); return true; },
      ready: () => true,
      savingData: () => mode.saving,
      list: async () => [...disk].map(([name, f]) => ({ name, bytes: new Blob([f.text]).size, at: f.at })),
      read: async name => new Blob([disk.get(name)!.text]),
      save: async (name, blob) => {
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
      sit() { link.here = backup; backup.now(); },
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
  return { folder, host, link, device, kept, text };
}

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('backup to the GM', () => {
  it('copies a player’s files into the seat’s folder as ordinary files and says when', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': '# Ann', 'Map.png': 'pixels' });
    expect(ann.backup.covers).toBe(false);
    await ann.done();
    expect(Object.keys(t.kept()).sort()).toEqual(['Map.png', 'Sheet.md']);
    expect(await t.text('', 'Sheet.md')).toBe('# Ann');
    expect(ann.backup.covers).toBe(true);
    expect(ann.backup.limit).toEqual({ bytes: 100_000_000, files: 100 });
    const [seat] = await backupOverview(t.folder);
    expect(seat).toMatchObject({ seat: ANN, files: 2, bytes: 11 });
    expect(seat.last).toBeGreaterThan(0);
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
    ann.backup.moved();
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
  });

  it('skips and names a file the GM has no room for, and goes on with the rest', async () => {
    const settings: BackupSettings = {};
    const t = table(settings);
    const ann = t.device(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`Note ${String(i).padStart(3, '0')}.md`, 'note ' + i])));
    ann.sit();
    await until('full', () => ann.backup.status.startsWith('The backup is full.'));
    expect(Object.keys(t.kept())).toHaveLength(100);
    const [left] = [...ann.backup.refused.keys()];
    expect(ann.backup.status).toBe('The backup is full. Not backed up: ' + left);
    expect(left in t.kept()).toBe(false);
    expect(ann.backup.covers).toBe(false);
    // A file that already has its place still follows its changes.
    const [first] = Object.keys(t.kept());
    ann.write(first, 'changed');
    ann.sit();
    await until('the change went up', async () => await t.text('', first) === 'changed');
    // The GM gives each seat more room: the file left out goes up.
    settings.files = 250;
    await ann.done();
    expect(Object.keys(t.kept())).toHaveLength(101);
    expect(ann.backup.limit).toEqual({ bytes: 100_000_000, files: 250 });
  }, 30_000);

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
    const phone = t.device({ 'Phone.md': 'typed' }, true);
    t.link.here = phone.backup;
    phone.backup.tick();
    await until('listed', () => phone.backup.missing.length === 1);
    await until('waits', () => /1 change waits\. Low bandwidth mode/.test(phone.backup.status));
    expect(phone.backup.paused).toBe(true);
    expect('Phone.md' in t.kept()).toBe(false);
    // Fetching back is the player's own action: it runs in this mode too.
    phone.backup.restoreAll();
    await until('restored', () => phone.texts()['Sheet.md'] === 'one');
    phone.backup.now();
    await until('backed up', () => 'Phone.md' in t.kept() && phone.backup.status.startsWith('All your files'));
    expect(phone.backup.paused).toBe(true);
  });

  it('listens only to the GM, and the GM’s page only to a seat of the game', async () => {
    const t = table();
    const ann = t.device({ 'Sheet.md': 'one' });
    await ann.done();
    const fake = { name: 'Evil.md', at: 1, bytes: 1, hash: 'a'.repeat(64) };
    ann.backup.receive('p_bob', { op: 'index', i: 0, files: [fake] });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(ann.backup.missing).toEqual([]);
    t.host.receive('p_bob', { op: 'put', file: fake, token: 'x'.repeat(36) });
    t.host.receive('guest', { op: 'probe' });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(await t.folder.seats()).toEqual([ANN]);
    // Without the GM at the table nothing is sent, and the page says why.
    t.link.gm = false;
    t.link.sent.length = 0;
    ann.write('Sheet.md', 'two');
    ann.backup.now();
    await until('waits for the GM', () => ann.backup.status === 'The backup runs while the GM is at the table.');
    expect(t.link.sent).toEqual([]);
  });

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
      expect(validBackup({ op: 'index', i: 0, files: [f as never] })).toBe(false);
    }
    expect(validBackup({ op: 'index', i: 0, files: [file, { ...file, state: 'old' }, { ...file, state: 'gone', since: 5 }] })).toBe(true);
    expect(validBackup({ op: 'index', i: 0, files: Array(26).fill(file) })).toBe(false);
    expect(validBackup({ op: 'drop', name: 'backup-index.json', base: file.hash })).toBe(false);
    expect(validBackup({ op: 'put', file, token: id, base: 'nope' })).toBe(false);
    expect(validBackup({ op: 'no', why: 'because' as never })).toBe(false);
    expect(validBackup({ op: 'request', file, request: id, state: 'gone' })).toBe(true);
    expect(validBackup({ op: 'steal' } as never)).toBe(false);
    expect(cleanBackupSettings({ off: true, megabytes: 250, files: 500 })).toEqual({ off: true, megabytes: 250, files: 500 });
    expect(cleanBackupSettings({ off: 'yes', megabytes: 1e9, files: -1 })).toBeUndefined();
    expect(backupLimit({ megabytes: 250, files: 500 })).toEqual({ bytes: 250_000_000, files: 500 });
  });
});
