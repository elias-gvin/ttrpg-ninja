import { describe, expect, it, vi } from 'vitest';
import { readFeatures } from './config';

vi.mock('./rtc/room', () => ({ Room: class { peers = new Map(); } }));

describe('deployment availability', () => {
  it('preserves established paths and only opts into experiments explicitly', () => {
    expect(readFeatures()).toEqual({
      backup: true, browserRecording: false, musicExtension: false, boardAnnotations: false,
      adaptiveBitrate: false, liveStreamReconfiguration: false, sfu: false, removeOldCopies: false,
    });
    expect(readFeatures({ musicExtension: true }).musicExtension).toBe(true);
    expect(readFeatures({ backup: false }).backup).toBe(false);
    expect(readFeatures({ sfu: true }).sfu).toBe(true);
    expect(readFeatures(JSON.parse('{"sfu":"true","backup":"true"}'))).toMatchObject({ sfu: false, backup: false });
  });

  it('requires an explicit browser recording opt-in, including on older deployments', () => {
    expect(readFeatures({ browserRecording: true }).browserRecording).toBe(true);
    expect(readFeatures(JSON.parse('{"distributedRecording":true}')).browserRecording).toBe(false);
    expect(readFeatures(JSON.parse('{"browserRecording":"true"}')).browserRecording).toBe(false);
  });

  it('disables optional protocols without removing personal files and copies', async () => {
    vi.stubGlobal('window', { tableConfig: { features: { backup: false, browserRecording: false } } });
    vi.resetModules();
    try {
      const { Session } = await import('./state/session');
      const s = new Session({ room: 'demo', gmId: 'gm', id: 'alice', name: 'Alice' });
      expect(s.files.backup).toBeUndefined();
      expect(s.tracks).toBeUndefined();
      expect(s.capture).toBeUndefined();
      expect(s.files.personal).toBeTruthy();
      expect(s.files.copies).toBeTruthy();
    } finally { vi.unstubAllGlobals(); vi.resetModules(); }
  });
});
