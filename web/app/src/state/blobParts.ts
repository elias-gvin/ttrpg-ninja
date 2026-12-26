import { base64ToBlob, blobToBase64, PART_CHARS, partsFor } from './chat';

type Piece = { i: number; n: number; data: string };

/** Chat sends base64 pieces. The caller owns authorization
 * and cancellation. Yield between batches to leave room for audio. */
export async function sendBlobParts(blob: Blob, send: (piece: Piece) => boolean) {
  const b64 = await blobToBase64(blob);
  const n = partsFor(blob.size);
  for (let i = 0; i < n; i++) {
    if (!send({ i, n, data: b64.slice(i * PART_CHARS, (i + 1) * PART_CHARS) })) return;
    if (i % 8 === 7 && i + 1 < n) await new Promise(resolve => setTimeout(resolve, 10));
  }
}

/** Announced size bounds allocation. Duplicates never count as progress. */
export class BlobParts {
  private readonly parts: string[];
  private count = 0;

  constructor(private readonly bytes: number) {
    this.parts = new Array(partsFor(bytes));
  }

  add({ i, n, data }: Piece) {
    if (n !== this.parts.length || i < 0 || i >= n || this.parts[i] !== undefined) return false;
    this.parts[i] = data;
    this.count++;
    return true;
  }

  get complete() { return this.count === this.parts.length; }

  finish(type: string) {
    const blob = base64ToBlob(this.parts.join(''), type);
    if (!this.complete || blob.size !== this.bytes) throw new Error('Incomplete file');
    return blob;
  }
}
