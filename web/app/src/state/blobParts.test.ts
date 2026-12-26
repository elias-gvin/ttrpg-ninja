import { expect, it } from 'vitest';
import { BlobParts, sendBlobParts } from './blobParts';
import { PART_CHARS } from './chat';

it('reassembles out-of-order pieces and ignores duplicates and inconsistent counts', async () => {
  const blob = new Blob(['a'.repeat(PART_CHARS), 'end']);
  const pieces: { i: number; n: number; data: string }[] = [];
  await sendBlobParts(blob, part => { pieces.push(part); return true; });
  expect(pieces).toHaveLength(2);
  const incoming = new BlobParts(blob.size);
  expect(incoming.add({ ...pieces[0], n: 1 })).toBe(false);
  expect(incoming.add(pieces[1])).toBe(true);
  expect(incoming.add(pieces[1])).toBe(false);
  expect(incoming.complete).toBe(false);
  expect(incoming.add(pieces[0])).toBe(true);
  expect(incoming.complete).toBe(true);
  expect(await incoming.finish('text/plain').text()).toBe(await blob.text());
});

it('rejects a complete set with the wrong byte count and accepts an empty file', () => {
  const incoming = new BlobParts(2);
  incoming.add({ i: 0, n: 1, data: btoa('x') });
  expect(() => incoming.finish('text/plain')).toThrow('Incomplete file');
  expect(new BlobParts(0).finish('text/plain').size).toBe(0);
});

it('stops sending as soon as the connection is no longer allowed', async () => {
  const indices: number[] = [];
  await sendBlobParts(new Blob(['x'.repeat(3 * PART_CHARS)]), part => {
    indices.push(part.i);
    return part.i === 0;
  });
  expect(indices).toEqual([0, 1]);
});
