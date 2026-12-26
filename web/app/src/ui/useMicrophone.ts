import { useRef } from 'react';
import { MicGate, openTrack } from '../rtc/media';
import type { Room } from '../rtc/room';
import type { JoinResult } from './JoinScreen';

/** Own the device track and the optional threshold filter together. The SDK
 * stops replaced tracks, so the filter needs a separate input while starting. */
export function useMicrophone(room: Room, joined: JoinResult, changed: () => void) {
  const stream = joined.stream;
  const waiting = useRef<AbortController | null>(null);
  const closed = useRef(false);
  const generation = useRef(0);
  const switching = useRef<Promise<void>>(Promise.resolve());
  /** The device and clean-up setting asked for last; the device stays unset until one is picked here. */
  const wanted = useRef<{ deviceId?: string; clean: boolean } | null>(null);
  // The microphone as the device gives it: what the level bar and the speaking outline
  // listen to. Without a sensitivity threshold this is also the track that is sent. With
  // one, the gate's track is sent, and this is the gate's own feed.
  const rawMic = useRef<MediaStreamTrack | undefined>(stream.getAudioTracks()[0]);
  const gateRef = useRef<MicGate | null>(null);
  /** True once the gate's track is the one being sent. */
  const gateLive = useRef(false);
  const micOnRef = useRef(joined.micOn);

  /** Turn the sensitivity threshold on (a level), change it, or off (undefined). */
  const applyGate = async (level: number | undefined) => {
    if (closed.current) return;
    const run = ++generation.current;
    const had = gateRef.current;
    if (level === undefined) {
      if (!had) return;
      waiting.current?.abort();
      gateRef.current = null;
      if (gateLive.current) {
        gateLive.current = false;
        // Back to the plain microphone. The gate's feed dies with the gate, so send a clone of it.
        const plain = had.feed.clone();
        plain.enabled = micOnRef.current;
        await room.replaceTrack(had.track, plain);
        rawMic.current = plain;
      }
      had.close();
      changed();
      return;
    }
    if (had) return had.setThreshold(level);
    const sent = rawMic.current;
    if (!sent) return;
    // The gate listens to its own clone: the SDK stops the track that was sent before
    // when another takes its place, and the microphone must stay open.
    const feed = sent.clone();
    feed.enabled = true;
    let g: MicGate;
    try {
      g = await MicGate.create(feed, level);
    } catch (err) {
      feed.stop();
      throw err;
    }
    if (generation.current !== run || rawMic.current !== sent) return g.close();
    gateRef.current = g;
    const swap = async () => {
      const now = rawMic.current;
      if (gateRef.current !== g || gateLive.current || !now) return;
      gateLive.current = true;
      g.track.enabled = micOnRef.current;
      g.feed.enabled = micOnRef.current;
      rawMic.current = g.feed;
      await room.replaceTrack(now, g.track);
      changed();
    };
    if (g.running) return swap();
    // A freshly reloaded page: the browser holds the sound engine back until a click.
    // Until then the plain microphone keeps going out, so nobody goes silent.
    const onClick = async () => {
      if (gateRef.current !== g) return window.removeEventListener('pointerdown', onClick);
      if (await g.resume()) {
        window.removeEventListener('pointerdown', onClick);
        await swap();
      }
    };
    waiting.current = new AbortController();
    window.addEventListener('pointerdown', onClick, { signal: waiting.current.signal });
  };
  /**
   * Open the microphone again, with another device or another clean-up setting, and put it
   * where the old one was. One switch at a time, and each opens what is wanted when it runs:
   * a slow device opening late, or a clean-up toggle pressed meanwhile, must not bring back
   * the microphone chosen before.
   */
  const replaceMic = (change: { deviceId?: string; clean: boolean }) => {
    wanted.current = { ...wanted.current, ...change };
    const next = switching.current.catch(() => undefined).then(async () => {
      if (closed.current) return;
      const want = wanted.current!;
      try {
        await openMic(want.deviceId ?? rawMic.current?.getSettings().deviceId, want.clean);
      } catch (error) {
        // A device that did not open is not wanted any more: the next switch starts from the one that works.
        if (wanted.current === want) wanted.current = { clean: want.clean };
        throw error;
      }
    });
    switching.current = next;
    return next;
  };
  const openMic = async (deviceId: string | undefined, clean: boolean) => {
    const track = await openTrack('audio', deviceId, clean);
    if (closed.current) return track.stop();
    track.enabled = micOnRef.current;
    const gateNow = gateRef.current;
    if (gateNow && gateLive.current) {
      // The gate's track stays the one that is sent; only what it listens to changes.
      gateNow.setSource(track);
    } else {
      try { await room.replaceTrack(rawMic.current, track); }
      catch (error) { track.stop(); throw error; }
      if (closed.current) return track.stop();
      if (gateNow) {
        // The gate is waiting for a click before it takes over: let it listen to the new microphone.
        const feed = track.clone();
        feed.enabled = true;
        gateNow.setSource(feed);
      }
    }
    rawMic.current = track;
  };

  function close() {
    if (closed.current) return;
    closed.current = true;
    generation.current++;
    waiting.current?.abort();
    rawMic.current?.stop();
    gateRef.current?.close();
    gateRef.current = null;
  }

  return {
    close, applyGate, replace: replaceMic, raw: rawMic.current,
    sent: gateLive.current ? gateRef.current?.track : rawMic.current,
    setEnabled(enabled: boolean) {
      micOnRef.current = enabled;
      if (rawMic.current) rawMic.current.enabled = enabled;
    },
  };
}
