/** Browser-local records are scoped to a room and seat, never to an invitation secret. */
export class LocalData<T> {
  constructor(private readonly area: string, private readonly scope: string) {}

  private async request<R>(write: boolean, run: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('table-' + this.area, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('records');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', write ? 'readwrite' : 'readonly');
      db.close();
      const request = run(tx.objectStore('records'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error('Storage unavailable.'));
    });
  }

  put(key: string, data: T) { return this.request(true, s => s.put(data, [this.scope, key])); }
  get(key: string): Promise<T | undefined> { return this.request(false, s => s.get([this.scope, key])); }
  remove(key: string) { return this.request(true, s => s.delete([this.scope, key])); }
  /** Removes every record of this scope. */
  clear() { return this.request(true, s => s.delete(IDBKeyRange.bound([this.scope], [this.scope, []]))); }
  /** Read keys and values in the same transaction, in IndexedDB key order. */
  async snapshot(): Promise<Map<string, T>> {
    let keys!: IDBRequest<IDBValidKey[]>;
    const values: T[] = await this.request(false, store => {
      const range = IDBKeyRange.bound([this.scope], [this.scope, []]);
      keys = store.getAllKeys(range);
      return store.getAll(range);
    });
    return new Map(keys.result.map((key, i) => [(key as string[])[1], values[i]]));
  }
  list(): Promise<T[]> {
    return this.request(false, s => s.getAll(IDBKeyRange.bound([this.scope], [this.scope, []])));
  }
}
