import { expect, it, vi } from 'vitest';
import { MicGate, openTrack } from '../rtc/media';
import { useMicrophone } from './useMicrophone';

vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }) }));
vi.mock('../rtc/media', () => ({ openTrack: vi.fn(), MicGate: { create: vi.fn() } }));

it('uses the working mic when cleanup changes during a failed device switch', async () => {
  const track = { getSettings: () => ({ deviceId: 'A' }), stop: vi.fn() } as unknown as MediaStreamTrack;
  const room = { replaceTrack: vi.fn() };
  const joined = { stream: { getAudioTracks: () => [track] }, micOn: true };
  const start = useMicrophone;
  const mic = start(room as unknown as Parameters<typeof start>[0], joined as Parameters<typeof start>[1], vi.fn());
  let fail!: (e: Error) => void;
  vi.mocked(openTrack).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockResolvedValue(track);
  const switching = mic.replace({ deviceId: 'B', clean: true });
  await vi.waitFor(() => expect(openTrack).toHaveBeenCalledOnce());
  const cleanup = mic.replace({ clean: false });
  fail(new Error('Unavailable'));
  await expect(switching).rejects.toThrow('Unavailable');
  await cleanup;
  expect(vi.mocked(openTrack).mock.calls).toEqual([['audio', 'B', true], ['audio', 'A', false]]);
  const pending = mic.replace({ clean: true });
  mic.close();
  await pending;
  expect(openTrack).toHaveBeenCalledTimes(2);
});

it.each([true, false])('commits the latest mute choice while replacing a mic initially enabled=%s', async initial => {
  const track = () => ({ enabled: initial, stop: vi.fn() }) as unknown as MediaStreamTrack;
  const before = track(), after = track();
  let resolve!: () => void;
  const room = { replaceTrack: vi.fn(() => new Promise<void>(done => { resolve = done; })) };
  const joined = { stream: { getAudioTracks: () => [before] }, micOn: initial };
  const start = useMicrophone;
  const mic = start(room as unknown as Parameters<typeof start>[0], joined as Parameters<typeof start>[1], vi.fn());
  vi.mocked(openTrack).mockResolvedValueOnce(after);
  const switching = mic.replace({ deviceId: 'B', clean: true });
  await vi.waitFor(() => expect(room.replaceTrack).toHaveBeenCalledOnce());
  mic.setEnabled(!initial);
  const whilePending = after.enabled;
  resolve();
  await switching;
  expect([whilePending, after.enabled]).toEqual([false, !initial]);
});

it('keeps gate changes and device switches in order, even when muted mid-swap', async () => {
  const track = (): MediaStreamTrack => ({ enabled: true, clone: track, stop: vi.fn() }) as unknown as MediaStreamTrack;
  const device = track(), next = track(), output = track();
  const gate = { feed: track(), track: output, running: true, close: vi.fn(), setSource(t: MediaStreamTrack) { this.feed = t; } };
  vi.mocked(MicGate.create).mockResolvedValueOnce(gate as unknown as MicGate);
  vi.mocked(openTrack).mockResolvedValueOnce(next);
  let resolve!: () => void;
  const room = { replaceTrack: vi.fn((_old: MediaStreamTrack, _track: MediaStreamTrack) => new Promise<void>(done => { resolve = done; })) };
  const joined = { stream: { getAudioTracks: () => [device] }, micOn: true };
  const start = useMicrophone;
  const mic = start(room as unknown as Parameters<typeof start>[0], joined as Parameters<typeof start>[1], vi.fn());
  const enabling = mic.applyGate(0.3);
  const switching = mic.replace({ deviceId: 'B', clean: true });
  await vi.waitFor(() => expect(room.replaceTrack).toHaveBeenCalledWith(device, output));
  mic.setEnabled(false);
  expect(output.enabled).toBe(false);
  resolve();
  await Promise.all([enabling, switching]);
  expect(gate.feed).toBe(next);
  expect([output.enabled, next.enabled]).toEqual([false, false]);
  mic.setEnabled(true);
  const disabling = mic.applyGate(undefined);
  await vi.waitFor(() => expect(room.replaceTrack).toHaveBeenCalledTimes(2));
  const plain = room.replaceTrack.mock.calls[1][1];
  expect(plain.enabled).toBe(false);
  mic.setEnabled(false);
  resolve();
  await disabling;
  expect(plain.enabled).toBe(false);
  expect(gate.close).toHaveBeenCalledOnce();
});
