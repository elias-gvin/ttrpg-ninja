import { describe, expect, it, vi } from 'vitest';
import { readFeatures } from './config';

vi.mock('./rtc/room', () => ({ Room: class { peers = new Map(); } }));

describe('deployment availability', () => {
  it('preserves established paths and only opts into experiments explicitly', () => {
    expect(readFeatures()).toEqual({
      peerSync: false, browserRecording: false, musicExtension: false, boardAnnotations: false,
      adaptiveBitrate: false, liveStreamReconfiguration: false, sfu: false,
    });
    expect(readFeatures({ musicExtension: true }).musicExtension).toBe(true);
    expect(readFeatures({ peerSync: true }).peerSync).toBe(true);
    expect(readFeatures({ sfu: true }).sfu).toBe(true);
    expect(readFeatures(JSON.parse('{"sfu":"true","peerSync":"true"}'))).toMatchObject({ sfu: false, peerSync: false });
  });

  it('requires an explicit browser recording opt-in, including on older deployments', () => {
    expect(readFeatures({ browserRecording: true }).browserRecording).toBe(true);
    expect(readFeatures(JSON.parse('{"distributedRecording":true}')).browserRecording).toBe(false);
    expect(readFeatures(JSON.parse('{"browserRecording":"true"}')).browserRecording).toBe(false);
  });

  it('disables optional protocols without removing personal files and copies', async () => {
    vi.stubGlobal('window', { tableConfig: { features: { peerSync: false, browserRecording: false } } });
    vi.resetModules();
    try {
      const { Session } = await import('./state/session');
      const s = new Session({ room: 'demo', gmId: 'gm', id: 'alice', name: 'Alice' });
      expect(s.sync).toBeUndefined();
      expect(s.tracks).toBeUndefined();
      expect(s.capture).toBeUndefined();
      expect(s.personal).toBeTruthy();
      expect(s.copies).toBeTruthy();
    } finally { vi.unstubAllGlobals(); vi.resetModules(); }
  });
});
