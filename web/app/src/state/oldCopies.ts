// What the former peer sync left behind in a browser. Until 26 December 2026 a page kept
// copies of other people's files for them. Backup to the GM (F17) replaced that, and its
// first rule is that players no longer store each other's files. No code reads the old
// copies any more, so they are removed. A person's own files live elsewhere and stay.

const DATABASES = ['table-replicas', 'table-replica-bases'];

interface Places {
  databases: Pick<IDBFactory, 'deleteDatabase'>;
}

/** Retain table.sync preferences. Backup still needs them to respect prior opt-outs. */
export function removeOldCopies(places?: Places): void {
  try {
    const databases = places?.databases ?? indexedDB;
    for (const name of DATABASES) databases.deleteDatabase(name);
  } catch { /* Storage is blocked: nothing was ever kept here. */ }
}
