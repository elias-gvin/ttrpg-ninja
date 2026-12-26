import { FilesHost } from './files';
import { personalDisk } from './personalDisk';
import { copyStorage, occupied, separateFolders, type StorageChange } from './storageCopy';
import { zip, type ZipEntry } from './zip';

type Directory = FileSystemDirectoryHandle;
type Parent = Directory & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};
// The location and the identity of its backup history are committed together.
type Choice = ({ mode: 'browser' } | { mode: 'folder'; parent: Parent }) & { id?: string };
type Picker = (options: { mode: 'readwrite'; id: string }) => Promise<Parent>;

async function preference(key: string[], choice?: Choice): Promise<Choice | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('table-personal-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('locations');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction('locations', choice ? 'readwrite' : 'readonly');
    db.close();
    const store = tx.objectStore('locations');
    const req = choice ? store.put(choice, key) : store.get(key);
    tx.oncomplete = () => resolve(choice ?? req.result);
    tx.onabort = () => reject(tx.error ?? new Error('Could not access the saved folder choice.'));
  });
}

/** Dedicated to one room and seat. No invitation secrets or player names go on disk. */
export class PersonalFiles {
  host: FilesHost | null = null;
  location = '';
  error = '';
  busy = false;
  private readonly picker = typeof window === 'undefined' ? undefined
    : (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(window);
  get canPick(): boolean { return !!this.picker; }
  private readonly key: string[];
  private current?: { dir: Directory; mode: Choice['mode'] };
  private pending: (Choice & { mode: 'folder' }) | null = null;
  async browse() {
    if (!this.current || this.inBrowser) return;
    const picker = (window as Window & { showOpenFilePicker?: (o: unknown) => Promise<unknown> }).showOpenFilePicker;
    try { await picker?.({ startIn: this.current.dir }); }
    catch (e) { if ((e as DOMException).name !== 'AbortError') throw e; }
  }
  get needsPermission(): boolean { return this.pending !== null; }
  get inBrowser(): boolean { return this.current?.mode === 'browser'; }

  constructor(room: string, seat: string, private readonly changed: () => void,
    private readonly pendingWrites: () => Promise<unknown> | undefined = () => undefined,
    private readonly activated: (id: string | undefined, changed: boolean) => void = () => {}) {
    this.key = [room, seat];
  }

  /** Never prompt or create a missing directory on a return visit. */
  restore(): Promise<void> {
    if (this.host || this.pending) return Promise.resolve();
    return this.run(async () => {
      const choice = await preference(this.key);
      if (!choice) return;
      if (choice.mode === 'folder' && await choice.parent.queryPermission({ mode: 'readwrite' }) !== 'granted') {
        this.pending = choice;
        this.location = choice.parent.name;
        return;
      }
      await this.open(choice, false);
    });
  }

  choose(mode: 'browser' | 'folder' | 'reconnect'): Promise<StorageChange<void> | undefined> {
    return this.run(async () => {
      // Invoke the picker or permission request in the original click, before any storage work.
      if (mode === 'reconnect') {
        const saved = this.pending;
        if (!saved || await saved.parent.requestPermission({ mode: 'readwrite' }) !== 'granted') {
          throw new Error('Allow read and write access to reconnect this folder.');
        }
        await this.open(saved, false);
        return;
      }
      let choice: Choice;
      if (mode === 'folder') {
        if (!this.picker) throw new Error('Folder selection is unavailable in this browser.');
        let parent: Parent;
        try {
          parent = await this.picker({ mode: 'readwrite', id: 'personal-files' });
        } catch (e) {
          if ((e as DOMException).name === 'AbortError') return;
          throw e;
        }
        choice = { mode, parent };
      } else {
        choice = { mode };
      }
      if (this.current) return this.plan(this.current.dir, choice);
      await this.open(choice, true);
    });
  }

  /**
   * Every file of this seat with the history of its notes, as one archive to keep (F16).
   * Browser storage goes with the site data and a phone cannot choose a folder, so this
   * is the one way to hold a copy there. Files the owner removed are left out.
   */
  exportAll(): Promise<Blob> {
    return this.exclusive(async () => {
      const root = this.current?.dir;
      if (!root) throw new Error('Choose where your files live first.');
      await this.pendingWrites();
      const entries: ZipEntry[] = [];
      const walk = async (dir: Directory, path: string) => {
        for await (const [name, entry] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
          if (entry.kind === 'directory') {
            if (!path && name === 'removed-files') continue;
            // A removed note can leave snapshots in note-history/<note name>/.
            if (path === 'note-history/') {
              try { await root.getFileHandle(name); }
              catch (e) {
                if ((e as DOMException).name === 'NotFoundError') continue;
                throw e;
              }
            }
            await walk(entry as Directory, path + name + '/');
          } else {
            const file = await (entry as FileSystemFileHandle).getFile();
            entries.push({ path: path + name, blob: file, at: file.lastModified });
          }
        }
      };
      await walk(root, '');
      if (!entries.length) throw new Error('There are no files to export yet.');
      return zip(entries.sort((a, b) => a.path.localeCompare(b.path)));
    });
  }

  private async target(choice: Choice) {
    const parent = choice.mode === 'folder' ? choice.parent : await navigator.storage.getDirectory();
    // Fixed-length, case-insensitive-safe names even on a shared external drive.
    const scope = new TextEncoder().encode(JSON.stringify(this.key));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', scope));
    const name = 'Table-' + Array.from(hash.slice(0, 12), n => n.toString(16).padStart(2, '0')).join('');
    return { parent, name, location: choice.mode === 'folder' ? `${parent.name}/${name}` : 'This browser' };
  }

  private async plan(source: Directory, choice: Choice): Promise<StorageChange<void>> {
    const { parent, name, location } = await this.target(choice);
    if (await source.resolve(parent)) throw new Error('Choose a folder outside your current seat folder.');
    let existing: Directory | undefined;
    try {
      existing = await parent.getDirectoryHandle(name);
    } catch (e) {
      if ((e as DOMException).name !== 'NotFoundError') throw e;
    }
    if (existing) await separateFolders(source, existing);
    return {
      destination: location,
      occupied: !!existing && await occupied(existing),
      apply: (action, progress) => this.exclusive(async () => {
        if (this.current?.dir !== source) throw new Error('Storage changed. Choose a location again.');
        await this.pendingWrites();
        const dir = await parent.getDirectoryHandle(name, { create: true });
        if (action === 'copy') await copyStorage(source, dir, 'seat', progress);
        await this.activate(dir, choice, location, true);
      }),
    };
  }

  private async open(choice: Choice, create: boolean) {
    const { parent, name, location } = await this.target(choice);
    const dir = await parent.getDirectoryHandle(name, { create });
    await this.activate(dir, choice, location, create);
  }

  private async activate(dir: Directory, choice: Choice, location: string, remember: boolean) {
    if (remember) {
      choice.id = crypto.randomUUID();
      await preference(this.key, choice);
    }
    this.current = { dir, mode: choice.mode };
    this.host = new FilesHost(personalDisk(dir));
    this.location = location;
    this.pending = null;
    this.activated(choice.id, remember);
  }

  private async exclusive<T>(task: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('A storage change is already in progress.');
    this.busy = true;
    this.error = '';
    this.changed();
    try {
      return await task();
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  private async run<T>(task: () => Promise<T>) {
    if (this.busy) return;
    try {
      return await this.exclusive(task);
    } catch (e) {
      this.error = (e as DOMException)?.name === 'NotFoundError'
        ? 'The saved folder is missing. Check the drive or choose a location.'
        : (e as Error)?.message || 'Could not open your files.';
      this.changed();
    }
  }
}
