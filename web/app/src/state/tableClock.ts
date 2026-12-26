import type { TableState } from '../protocol/messages';

export const EMPTY_MS = 120_000;
export const GM_AWAY_MS = 30 * 60_000;
const WARN_MS = 5 * 60_000;
/** A GM page back after a long absence waits this long for a seat to say that play went on... */
export const CHECK_MS = 8_000;
/** ...and up to this long while a seat is at the table and has not said it yet: its link may be slow. */
export const CHECK_MOST_MS = 30_000;

/** A disconnected group can only decide from the presences it has actually seen.
 * An ended session ID wins over stale announcements for that same evening. */
export class TableClock {
  startedAt: number | null = null;
  closed = 0;
  closedAt = 0;
  gmAt = 0;
  private emptySince?: number;
  private lastWrite = 0;

  constructor(private readonly storageKey?: string) {}

  /** Reloads and remote takeovers must respect the same explicit End. */
  canResume(startedAt: number) { return startedAt > this.closed; }

  get period() { return this.startedAt ?? -this.closed; }

  get state(): TableState {
    return { startedAt: this.startedAt, gmAt: this.gmAt, closed: this.closed };
  }

  /** No permanent tab can fire a timer after all of them close. A recent observation
   * allows this seat to bridge a short outage. A stale record needs a live witness. */
  recover(now: number, includeActive = true): void {
    if (!this.storageKey) return;
    try {
      const row = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null');
      if (!row || !Number.isSafeInteger(row.closed) || row.closed < 0 || !Number.isSafeInteger(row.seen)) return;
      this.closed = row.closed;
      if (!includeActive || row.seen > now || now - row.seen >= EMPTY_MS || !Number.isSafeInteger(row.gmAt)
        || row.gmAt > now || now - row.gmAt >= GM_AWAY_MS) return;
      if (Number.isSafeInteger(row.startedAt) && row.startedAt > this.closed) {
        this.startedAt = row.startedAt;
        this.gmAt = row.gmAt;
      }
    } catch { /* No persistent storage. Wait for another page. */ }
  }

  remember(now: number, force = false): void {
    if (!this.storageKey || (!force && now - this.lastWrite < 2_000)) return;
    this.lastWrite = now;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({ ...this.state, seen: now }));
    } catch { /* The live table still works. */ }
  }

  begin(id: number, gmAt: number): void {
    this.startedAt = id;
    this.gmAt = gmAt;
    this.emptySince = undefined;
    this.remember(Date.now(), true);
  }

  finish(at: number): void {
    if (this.startedAt === null) return;
    this.closed = Math.max(this.closed, this.startedAt);
    this.closedAt = at;
    this.startedAt = null;
    this.emptySince = undefined;
    this.remember(Date.now(), true);
  }

  /** Temporary audiences can observe an empty table, but never extend its lifetime. */
  observe(now: number, gm: boolean, regular: boolean): 'idle' | 'active' | 'warn' | 'end' {
    if (this.startedAt === null) return 'idle';
    if (gm) this.gmAt = now;
    if (gm || regular) this.emptySince = undefined;
    else this.emptySince ??= now;
    if (this.emptySince !== undefined && now - this.emptySince >= EMPTY_MS) return 'end';
    if (now - this.gmAt >= GM_AWAY_MS) return 'end';
    if (gm || regular) this.remember(now);
    return now - this.gmAt >= GM_AWAY_MS - WARN_MS ? 'warn' : 'active';
  }
}
