import { expect, it } from 'vitest';
import { removeOldCopies } from './oldCopies';

it('removes what peer sync left in the browser, and nothing else', () => {
  const deleted: string[] = [];
  const kept = new Map([
    ['table.sync.["room","p_ann"]', '{"mine":true}'], ['table.backup.["room","p_ann"]', '{"on":true}'], ['theme', 'dark'],
  ]);
  removeOldCopies({
    databases: { deleteDatabase: name => { deleted.push(name); return {} as IDBOpenDBRequest; } },
    storage: { get length() { return kept.size; }, key: i => [...kept.keys()][i] ?? null, removeItem: key => { kept.delete(key); } },
  });
  // Other people's copies and what was agreed about them. A person's own files, the queue of
  // copies to send and the new backup's records are other databases.
  expect(deleted).toEqual(['table-replicas', 'table-replica-bases']);
  expect([...kept.keys()]).toEqual(['table.backup.["room","p_ann"]', 'theme']);
});

it('does nothing in a browser that blocks storage', () => {
  const blocked = { get length(): number { throw new Error('denied'); }, key: () => null, removeItem() {} };
  expect(() => removeOldCopies({ databases: { deleteDatabase: () => { throw new Error('denied'); } }, storage: blocked })).not.toThrow();
});
