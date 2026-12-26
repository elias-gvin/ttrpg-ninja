import { readHandover } from '../rtc/seatSwitch';
import { describe, expect, it, vi } from 'vitest';
import { forgetLive, handedOver, readLive, resumable, STALE_MS, writeLive } from './gmLive';

describe('the remembered GM session', () => {
  const now = 1_800_000_000_000;
  it('is resumed while its tab was alive recently', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 10 * STALE_MS, view: 'table', aliveAt: now - 60_000 }, now)?.gameId).toBe('g');
  });
  it('is not resumed at the GM absence cutoff', () => {
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table', aliveAt: now - STALE_MS }, now)).toBeNull();
  });
  it('preserves the last heartbeat for a check with remaining players after two minutes', () => {
    const record = { gameId: 'g', startedAt: now - 900_000, view: 'table', aliveAt: now - 120_000 };
    expect(resumable(record, now)).toEqual(record);
  });
  it('recognises an idle table only with a fresh heartbeat', () => {
    const idle = { gameId: 'g', startedAt: null, view: 'table' };
    expect(resumable(idle, now)).toBeNull();
    expect(resumable({ ...idle, aliveAt: now }, now)?.startedAt).toBeNull();
  });
  it('hands a running session to another device without what belongs to this one', () => {
    const record = { gameId: 'g', startedAt: now - 3 * STALE_MS, view: 'settings' as const, saveLog: false, board: true as const, music: 'device' as const, sharing: true, aliveAt: now - 5_000 };
    expect(resumable(record, now)?.startedAt).toBe(record.startedAt);
    expect(readHandover(JSON.stringify({ ...record, preciseLog: false }), 'g')).toBeUndefined();
    const state = readHandover(JSON.stringify({ ...record, closed: 0, preciseLog: false }), 'g')!;
    const live = handedOver(state, now);
    expect(live).toEqual({ gameId: 'g', closed: 0, startedAt: record.startedAt, view: 'table', saveLog: false, preciseLog: false, aliveAt: now });
    expect(resumable(live, now)?.startedAt).toBe(record.startedAt);
    expect(readHandover(JSON.stringify(record), 'other')).toBeUndefined();
    expect(handedOver({ ...state, startedAt: null }, now)).toMatchObject({ startedAt: null, view: 'table' });
    expect(readHandover(JSON.stringify({ ...state, closed: state.startedAt }), 'g')).toBeUndefined();
    expect(readHandover('{', 'g')).toBeUndefined();
  });

  it('forgets a public board if persisting the hidden state fails', () => {
    const items = new Map<string, string>();
    const storage = { getItem: items.get.bind(items), setItem: vi.fn(items.set.bind(items)), removeItem: items.delete.bind(items) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('sessionStorage', storage);
    try {
      const running = { gameId: 'g', startedAt: Date.now(), view: 'table' as const };
      writeLive({ ...running, board: true });
      expect(readLive()?.board).toBe(true);
      storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
      writeLive({ ...running, board: 'hidden' });
      expect(readLive()).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
  it('rejoins idle on reload, but a fresh tab needs an explicit takeover until Start', () => {
    const storage = () => {
      const items = new Map<string, string>();
      return { getItem: items.get.bind(items), setItem: items.set.bind(items), removeItem: items.delete.bind(items) };
    };
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    try {
      writeLive({ gameId: 'g', startedAt: null, view: 'table' });
      expect(readLive()?.startedAt).toBeNull();
      vi.stubGlobal('sessionStorage', storage());
      expect(readLive()).toBeNull();
      expect(readLive(true)?.gameId).toBe('g');
      writeLive({ gameId: 'g', startedAt: now, view: 'table' });
      vi.stubGlobal('sessionStorage', storage());
      expect(readLive()?.startedAt).toBe(now);
      forgetLive();
      expect(readLive()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('a record from before the sign of life counts from its start', () => {
    expect(resumable({ gameId: 'g', startedAt: now - 1000, view: 'table' }, now)?.startedAt).toBe(now - 1000);
    expect(resumable({ gameId: 'g', startedAt: now - STALE_MS - 1, view: 'table' }, now)).toBeNull();
  });
  it('anything else is not a session', () => {
    for (const v of [null, 'x', {}, { gameId: 1, startedAt: 1 }, { gameId: 'g' }]) expect(resumable(v, now)).toBeNull();
  });
});
