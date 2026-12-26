import { expect, it } from 'vitest';
import { zip } from './zip';

const entries = [
  { path: 'Нотатки героя.md', blob: new Blob(['# Ann\n']), at: Date.UTC(2026, 11, 26, 12) },
  { path: 'note-history/Нотатки героя.md/snapshot-1.md', blob: new Blob(['older']), at: Date.UTC(2026, 11, 25, 12) },
  { path: 'empty.md', blob: new Blob([]), at: 0 },
];

// test/idle-gm.mjs opens an exported archive with an ordinary unzip program.
it('makes an archive whose list of files matches its contents', async () => {
  const bytes = new Uint8Array(await (await zip(entries)).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(entries.length);
  let at = view.getUint32(end + 16, true);
  const text = new TextDecoder();
  for (const entry of entries) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const [size, nameLength, local] = [view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint32(at + 42, true)];
    expect(text.decode(bytes.subarray(at + 46, at + 46 + nameLength))).toBe(entry.path);
    // The local header says the same, and the bytes follow it.
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint32(local + 14, true)).toBe(view.getUint32(at + 16, true));
    const data = local + 30 + nameLength;
    expect(text.decode(bytes.subarray(data, data + size))).toBe(await entry.blob.text());
    at += 46 + nameLength;
  }
  expect(at).toBe(end);
});
