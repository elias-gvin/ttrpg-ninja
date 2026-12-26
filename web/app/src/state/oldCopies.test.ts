import { expect, it } from 'vitest';
import { removeOldCopies } from './oldCopies';

it('removes what peer sync left in the browser, and nothing else', () => {
  const deleted: string[] = [];
  removeOldCopies({
    databases: { deleteDatabase: name => { deleted.push(name); return {} as IDBOpenDBRequest; } },
  });
  // Other people's copies and what was agreed about them. A person's own files, the queue of
  // copies to send and the new backup's records are other databases.
  expect(deleted).toEqual(['table-replicas', 'table-replica-bases']);
});

it('does nothing in a browser that blocks storage', () => {
  expect(() => removeOldCopies({ databases: { deleteDatabase: () => { throw new Error('denied'); } } })).not.toThrow();
});
