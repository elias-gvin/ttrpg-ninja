import { useRef } from 'react';
import { MicGate, openTrack } from '../rtc/media';
import type { Room } from '../rtc/room';
import type { JoinResult } from './JoinScreen';

/** Own the device track and the optional threshold filter together. The SDK
 * stops replaced tracks, so the filter needs a separate input while starting. */
export function useMicrophone(room: Room, joined: JoinResult, changed: () => void) {
  const raw = useRef<MediaStreamTrack | undefined>(joined.stream.getAudioTracks()[0]);
  const gate = useRef<MicGate | null>(null);
  const waiting = useRef<AbortController | null>(null);
  const enabled = useRef(joined.micOn);
  const closed = useRef(false);
  const switching = useRef<Promise<void>>(Promise.resolve());

  // Device, cleanup and gate changes share one sender. Mute never waits in this queue.
  function enqueue(change: () => Promise<void>) {
    const next = switching.current.then(() => closed.current ? undefined : change());
    switching.current = next.catch(() => undefined);
    return next;
  }

  async function publish(previous: MediaStreamTrack | undefined, track: MediaStreamTrack) {
    track.enabled = false;
    try { await room.replaceTrack(previous, track); }
    catch (e) { track.stop(); throw e; }
    if (closed.current) { track.stop(); return false; }
    track.enabled = enabled.current;
    return true;
  }

  async function activate(g: MicGate) {
    if (gate.current !== g || raw.current === g.feed) return;
    try {
      if (!await publish(raw.current, g.track)) return;
    } catch (e) {
      gate.current = null;
      g.close();
      throw e;
    }
    g.feed.enabled = enabled.current;
    raw.current = g.feed;
    changed();
  }

  async function changeGate(level: number | undefined) {
    const had = gate.current;
    if (level === undefined) {
      if (!had) return;
      if (raw.current === had.feed) {
        const plain = had.feed.clone();
        if (!await publish(had.track, plain)) return;
        raw.current = plain;
      }
      waiting.current?.abort();
      gate.current = null;
      had.close();
      changed();
      return;
    }
    if (had) return had.setThreshold(level);
    if (!raw.current) return;
    const feed = raw.current.clone();
    let g: MicGate;
    try { g = await MicGate.create(feed, level); }
    catch (err) { feed.stop(); throw err; }
    if (closed.current) return g.close();
    gate.current = g;
    if (g.running) return activate(g);

    // A reloaded page may need a click to start its audio engine. Keep sending
    // the plain mic until then. Resume directly in the gesture, queue only the swap.
    const controller = waiting.current = new AbortController();
    window.addEventListener('pointerdown', async () => {
      if (!await g.resume()) return;
      controller.abort();
      await enqueue(() => activate(g)).catch(() => undefined);
    }, { signal: controller.signal });
  }

  async function openMic(deviceId: string | undefined, clean: boolean) {
    const track = await openTrack('audio', deviceId ?? raw.current?.getSettings().deviceId, clean);
    if (closed.current) return track.stop();
    const g = gate.current;
    if (g && raw.current === g.feed) {
      track.enabled = enabled.current;
      g.setSource(track);
    } else {
      if (!await publish(raw.current, track)) return;
      g?.setSource(track.clone());
    }
    raw.current = track;
  }

  function close() {
    if (closed.current) return;
    closed.current = true;
    waiting.current?.abort();
    raw.current?.stop();
    gate.current?.close();
    gate.current = null;
  }

  return {
    close, raw: raw.current,
    sent: gate.current && raw.current === gate.current.feed ? gate.current.track : raw.current,
    applyGate: (level: number | undefined) => enqueue(() => changeGate(level)),
    replace: ({ deviceId, clean }: { deviceId?: string; clean: boolean }) => enqueue(() => openMic(deviceId, clean)),
    setEnabled(on: boolean) {
      enabled.current = on;
      if (raw.current) raw.current.enabled = on;
      const g = gate.current;
      if (g) {
        g.feed.enabled = on;
        if (raw.current === g.feed) g.track.enabled = on;
      }
    },
  };
}
