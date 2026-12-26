// What the former peer sync left behind in a browser. Until 26 December 2026 a page kept
// copies of other people's files for them. Backup to the GM (F17) replaced that, and its
// first rule is that players no longer store each other's files. No code reads the old
// copies any more, so they are removed. A person's own files live elsewhere and stay.

const DATABASES = ['table-replicas', 'table-replica-bases'];
const CHOICES = 'table.sync.';

interface Places {
  databases: Pick<IDBFactory, 'deleteDatabase'>;
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'>;
}

/** Removes the old copies and the choices that went with them. A browser that blocks storage has none. */
export function removeOldCopies(places?: Places): void {
  try {
    const { databases, storage } = places ?? { databases: indexedDB, storage: localStorage };
    for (const name of DATABASES) databases.deleteDatabase(name);
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith(CHOICES)) storage.removeItem(key);
    }
  } catch { /* Storage is blocked: nothing was ever kept here. */ }
}
