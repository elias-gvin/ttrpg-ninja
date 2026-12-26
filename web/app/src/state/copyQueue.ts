import { randomId } from '../protocol/link';
import { allowed, GM_FILES, MAX_SHARED_BYTES, typeOf, validPerson } from './files';

export interface PendingCopy {
  id: string;
  to: string;
  name: string;
  blob: Blob;
  created: number;
}

const LIMIT = 100;
const full = () => new Error(`The outbox holds up to ${LIMIT} copies. Deliver or cancel some first.`);

/** Resolve writes only after the transaction commits, including any quota check. */
async function access<T>(
  table: 'outbox' | 'receipts',
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('table-copies', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('outbox');
      open.result.createObjectStore('receipts');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(table, mode);
    db.close(); // Existing transactions finish before the connection closes.
    tx.onabort = () => reject(tx.error ?? new Error('Could not save the copy.'));
    const result = run(tx.objectStore(table));
    tx.oncomplete = () => resolve(result());
  });
}

/** One device, game and seat. The caller checks actual membership before sending. */
export class CopyQueue {
  constructor(private readonly scope: string) {
    if (!scope) throw new Error('Missing copy queue scope.');
  }

  private range(): IDBKeyRange {
    // All [scope, string ID] keys, including when another scope shares this prefix.
    return IDBKeyRange.bound([this.scope], [this.scope, []]);
  }

  async enqueue(name: string, blob: Blob, recipients: string[]): Promise<void> {
    if (!allowed(name, false)) throw new Error('Send a Markdown note, picture or PDF.');
    if (blob.size > MAX_SHARED_BYTES) throw new Error('This file is too large to send.');
    const people = [...new Set(recipients)];
    if (!people.length || people.some(id => !validPerson(id) || (id !== GM_FILES && !/^(p|gm)_.+/.test(id)))) {
      throw new Error('Choose a permanent player or the GM.');
    }
    if (people.length > LIMIT) throw full();

    // A File may still refer to a changing disk file. Capture exactly these bytes now.
    const snapshot = new Blob([await blob.arrayBuffer()], { type: typeOf(name) });
    const created = Date.now();
    const copies = people.map(to => ({ id: randomId(20), to, name, blob: snapshot, created }));
    const saved = await access('outbox', 'readwrite', store => {
      // Count and insert in the same transaction so two tabs cannot exceed the limit.
      const count = store.count(this.range());
      count.onsuccess = () => {
        if (count.result + copies.length <= LIMIT) {
          for (const copy of copies) store.add(copy, [this.scope, copy.id]);
        }
      };
      return () => count.result + copies.length <= LIMIT;
    });
    if (!saved) throw full();
  }

  pending(): Promise<PendingCopy[]> {
    return access('outbox', 'readonly', store => {
      const rows = store.getAll(this.range());
      return () => rows.result.sort((a: PendingCopy, b: PendingCopy) => a.created - b.created);
    });
  }

  remove(id: string): Promise<void> {
    return access('outbox', 'readwrite', store => {
      store.delete([this.scope, id]);
      return () => undefined;
    });
  }

  received(from: string, id: string): Promise<boolean> {
    return access('receipts', 'readonly', store => {
      const row = store.get([this.scope, from, id]);
      return () => row.result === true;
    });
  }

  confirm(from: string, id: string): Promise<void> {
    return access('receipts', 'readwrite', store => {
      store.put(true, [this.scope, from, id]);
      return () => undefined;
    });
  }
}
