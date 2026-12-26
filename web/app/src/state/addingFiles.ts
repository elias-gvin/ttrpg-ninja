// Files on their way into the folder. One per session, so it outlives the files panel:
// closing the panel while ten PDFs are being added neither stops them nor hides the one
// that failed (the rail's 📁 icon shows it, and the row is there when the panel opens again).

import type { FileKind } from './files';

/** A file being added to the folder or waiting for retry. */
export interface Adding {
  id: number;
  name: string;
  kind: FileKind;
  blob: Blob;
  failed?: string;
}

/** How long a file that just arrived keeps its mark in the list. */
export const ARRIVED_MS = 6000;

export class AddingFiles {
  rows: readonly Adding[] = [];
  /** Names that arrived a moment ago. */
  arrived: ReadonlySet<string> = new Set();
  /** The open panel lists the folder again here, so a file is in the list before it leaves "being added". */
  listed?: () => Promise<unknown>;
  private seq = 0;
  private readonly going = new Set<number>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly write: (name: string, blob: Blob) => Promise<unknown>,
    private readonly words: (e: unknown, name: string) => string,
    private readonly arrivedMs = ARRIVED_MS,
  ) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  get anyFailed(): boolean { return this.rows.some(r => r.failed); }

  /** Every file shows at once in "being added"; they go one after the other. */
  async add(files: Omit<Adding, 'id' | 'failed'>[]): Promise<void> {
    const rows = files.map(f => ({ ...f, id: ++this.seq }));
    this.set([...this.rows, ...rows]);
    for (const row of rows) await this.send(row.id);
  }

  /** Try a file that failed again. */
  retry(id: number): Promise<void> { return this.send(id); }

  remove(id: number): void {
    if (!this.going.has(id)) this.set(this.rows.filter(r => r.id !== id));
  }

  private async send(id: number): Promise<void> {
    const row = this.rows.find(r => r.id === id);
    // One write per file at a time: a second "Try again" must not write it twice.
    if (!row || this.going.has(id)) return;
    this.going.add(id);
    this.patch(id, undefined);
    try {
      await this.write(row.name, row.blob);
    } catch (e) {
      this.going.delete(id);
      this.patch(id, this.words(e, row.name));
      return;
    }
    await this.listed?.().catch(() => undefined);
    this.going.delete(id);
    this.arrived = new Set(this.arrived).add(row.name);
    this.set(this.rows.filter(r => r.id !== id));
    setTimeout(() => {
      const next = new Set(this.arrived);
      next.delete(row.name);
      this.arrived = next;
      this.emit();
    }, this.arrivedMs);
  }

  private patch(id: number, failed: string | undefined): void {
    this.set(this.rows.map(r => (r.id === id ? { ...r, failed } : r)));
  }

  private set(rows: readonly Adding[]): void {
    this.rows = rows;
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
