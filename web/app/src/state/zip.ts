// A ZIP archive without compression: enough to hand a folder over as one file on any
// device, a phone included. The plain format holds up to 65,535 files and 4 GB: more is
// refused in words, never written as a broken archive.

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time, as the format wants them: local time, two-second steps. */
function dosTime(at: number): [number, number] {
  const d = new Date(at);
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return [
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  ];
}

export interface ZipEntry {
  /** Path inside the archive, with "/" between folders. */
  path: string;
  blob: Blob;
  at: number;
}

const MOST_ENTRIES = 0xffff;
const MOST_BYTES = 0xffffffff;
const tooMuch = () => new Error('Too many or too large files for one archive. Copy the folder itself.');

export async function zip(entries: ZipEntry[]): Promise<Blob> {
  if (entries.length > MOST_ENTRIES) throw tooMuch();
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let size = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.path);
    if (name.length > 0xffff || offset + size + entry.blob.size > MOST_BYTES - 0x20000) throw tooMuch();
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    const [time, date] = dosTime(entry.at);
    // Shared by the local header and the directory: version 2.0, UTF-8 names, stored.
    const common = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 0, time, date].forEach((v, i) => common.setUint16(i * 2, v, true));
    common.setUint32(10, crc32(data), true);
    common.setUint32(14, data.length, true);
    common.setUint32(18, data.length, true);
    common.setUint16(22, name.length, true);
    const local = new Uint8Array(30 + name.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(new Uint8Array(common.buffer), 4);
    local.set(name, 30);
    const listed = new Uint8Array(46 + name.length);
    const view = new DataView(listed.buffer);
    view.setUint32(0, 0x02014b50, true);
    // "Made on Unix": some unzip programs convert names from an old DOS code page otherwise.
    // Unix then wants the file's permissions here too: an ordinary readable file.
    view.setUint16(4, (3 << 8) | 20, true);
    listed.set(new Uint8Array(common.buffer), 6);
    view.setUint32(38, (0o100644 << 16) >>> 0, true);
    view.setUint32(42, offset, true);
    listed.set(name, 46);
    parts.push(local, data);
    directory.push(listed);
    size += listed.length;
    offset += local.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end.buffer], { type: 'application/zip' });
}
