import { useEffect, useMemo, useRef, useState } from 'react';
import { playBell } from '../rtc/bell';
import { CallCamera } from '../rtc/callCamera';
import type { CameraBackground } from '../rtc/cameraBackground';
import { listDevices, type Devices } from '../rtc/media';
import { Voices } from '../rtc/voices';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { Session } from '../state/session';
import type { JoinResult } from './JoinScreen';
import { useMicrophone } from './useMicrophone';

interface Call {
  session: Session;
  joined: JoinResult;
  watch: boolean;
  closeMenu(): void;
  onSession?: (session: Session | null) => void;
}

export function useCallMedia({ session, joined, watch, closeMenu, onSession }: Call) {
  const room = session.room;
  const id = session.author;
  const moved = room.seatStatus === 'moved';
  const [micOn, setMicOn] = useState(joined.micOn);
  const [switchingData, setSwitchingData] = useState(false);
  const switchingDataNow = useRef(false);
  const [camOn, setCamOn] = useState(joined.camOn);
  const [error, setError] = useState<string>();
  const [volumes, setVolumes] = useState(() => loadPrefs().volumes);
  const [devices, setDevices] = useState<Devices>({ cameras: [], mics: [], speakers: [] });
  const [, bump] = useState(0);
  const [speakerId, setSpeakerId] = useState(joined.speakerId);
  const [cleanup, setCleanup] = useState(() => loadPrefs().cleanup !== false);
  const [gate, setGate] = useState(() => loadPrefs().gate);
  const stream = joined.stream;
  // ☕ Away (N5): mic and camera off, the table dimmed and silent except the bell.
  // `beforeAway` is what "I'm back" gives back.
  const [away, setAwayState] = useState(false);
  const beforeAway = useRef({ mic: joined.micOn, cam: joined.camOn });
  /** The GM turned this page's microphone off (N5): a short note until dismissed or the mic is on again. */
  const [gmMuted, setGmMuted] = useState(false);
  /** GM: just back from Away, so the app offers to call everyone back (N5). */
  const [offerCallBack, setOfferCallBack] = useState(false);
  /**
   * The GM's bell rang (review of N5): a banner that says so, until clicked or until the
   * person comes back from Away. Shown on every ring, because the sound may not play: a page
   * reloaded and not clicked since may not make sound at all. A click on it lets the sound
   * engine start, so the next ring is heard.
   */
  const [bellBanner, setBellBanner] = useState<'all' | 'you' | null>(null);

  // Opening the device and preparing an effect can outlive a mute or a break.
  const mediaNow = useRef({ away, mic: micOn });
  mediaNow.current = { away, mic: micOn };

  const mic = useMicrophone(room, joined, () => bump(n => n + 1));
  const [camera] = useState(() => new CallCamera(
    room, stream, joined.camOn, session.saveData,
    () => bump(n => n + 1),
    message => {
      beforeAway.current.cam = false;
      applyMedia({ mic: mediaNow.current.mic, cam: false }, mediaNow.current.away);
      setError(message);
    },
  ));
  const closed = useRef(false);
  const release = () => {
    if (closed.current) return;
    closed.current = true;
    mic.close();
    camera.close();
    stream.getTracks().forEach(track => track.stop());
    session.dispose();
  };

  useEffect(() => {
    let alive = true;
    onSession?.(session);
    camera.joined = room.join(stream, { mic: joined.micOn, cam: joined.camOn });
    camera.joined.then(() => {
      if (alive && !closed.current && gate !== undefined) void mic.applyGate(gate).catch(() => undefined);
    }).catch((err: unknown) => {
      if (alive) setError((err as Error)?.message || 'Could not connect to the room.');
    });
    const refresh = () => { if (!watch) void listDevices().then((d) => alive && setDevices(d)); };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
      onSession?.(null);
      release();
      void room.leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the table opens: this joins the room and the cleanup leaves it
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `release` is new on every render and guards itself with a ref
  useEffect(() => { if (moved) release(); }, [moved]);

  // Who is speaking: measured here, from the sound this page receives.
  const voices = useMemo(() => new Voices(), []);
  useEffect(() => {
    voices.onChange = () => bump((n) => n + 1);
    return () => voices.close();
  }, [voices]);

  const hasMic = stream.getAudioTracks().length > 0;
  // A stopped sender can remain in the stream until the room finishes renegotiating.
  const hasCam = camera.raw?.readyState === 'live';

  /** Turn the microphone and camera on or off, and tell everyone (with the away state). */
  const applyMedia = (next: { mic: boolean; cam: boolean }, isAway: boolean) => {
    stream.getAudioTracks().forEach((t) => (t.enabled = next.mic));
    const cam = camera.setEnabled(next.cam);
    mediaNow.current = { away: isAway, mic: next.mic };
    mic.setEnabled(next.mic);
    setMicOn(next.mic);
    setCamOn(cam);
    room.setMedia({
      mic: next.mic && stream.getAudioTracks().length > 0,
      cam: cam && stream.getVideoTracks().length > 0,
      away: isAway,
    });
  };

  const changeData = async (next: boolean) => {
    if (switchingDataNow.current || closed.current || next === session.saveData) return;
    switchingDataNow.current = true;
    setSwitchingData(true);
    closeMenu();
    try {
      savePrefs({ saveData: next, camOn: false });
      if (next) {
        beforeAway.current.cam = false;
        applyMedia({ mic: micOn, cam: false }, away);
        await camera.suspend();
      }
      if (!closed.current) await session.dataMode(next);
    } catch { setError('Could not update all media connections. Rejoin to apply the change.'); }
    finally {
      if (!session.saveData) camera.resume();
      switchingDataNow.current = false;
      if (!closed.current) setSwitchingData(false);
    }
  };

  const replaceCamera = (deviceId: string | undefined, start: boolean) => {
    const stopped = session.cameraStoppedByGm;
    return camera.replace({
      device: { id: deviceId, start },
      blocked: () => session.saveData || mediaNow.current.away || session.cameraStoppedByGm !== stopped,
    });
  };

  // A fast click on an off camera must never publish raw video while a
  // background is being prepared. A mute must still take effect immediately.
  const changingBackground = useRef(false);
  const enableCamera = async () => {
    if (changingBackground.current) return;
    if (session.saveData || away || switchingDataNow.current) return;
    try {
      if (!await replaceCamera(loadPrefs().camId, true)) return;
      if (switchingDataNow.current || session.saveData || mediaNow.current.away || !camera.setEnabled(true)) return;
      setCamOn(true);
      room.setMedia({ mic: mediaNow.current.mic && hasMic, cam: true });
    } catch (error) { setError((error as Error).message || 'Could not start the camera. Check camera access.'); }
  };

  const changeCameraBackground = async (background: CameraBackground) => {
    if (changingBackground.current || switchingDataNow.current || closed.current) return false;
    // The effect and its file live only in this call. Never auto-publish the
    // unprocessed camera after a reload, including the GM's automatic join.
    if (background.mode !== 'off') {
      savePrefs({ camOn: false });
      if (loadPrefs().camOn) setError('Could not save your camera preference. Turn the camera off before rejoining.');
    }
    changingBackground.current = true;
    bump(n => n + 1);
    try { return await camera.replace({ background, blocked: () => session.saveData }); }
    finally {
      changingBackground.current = false;
      if (!closed.current) bump(n => n + 1);
    }
  };

  const toggle = (kind: 'mic' | 'cam') => {
    if (kind === 'cam' && (switchingDataNow.current || session.saveData || (!camOn && changingBackground.current))) return;
    const next = { mic: kind === 'mic' ? !micOn : micOn, cam: kind === 'cam' ? !camOn : camOn };
    if (next.mic) setGmMuted(false);
    if (next.cam) setGmStoppedCamera(false);
    if (kind === 'cam') {
      if (!next.cam) camera.cancelStart();
      else if (stream.getVideoTracks()[0]?.readyState !== 'live') {
        void enableCamera();
        return;
      }
    }
    applyMedia(next, false);
    // Only an explicit toggle changes that device's preference. Away, a GM
    // stop, or muting the microphone must not opt the camera back in.
    savePrefs(kind === 'mic' ? { micOn: next.mic } : { camOn: next.cam && camera.background.mode === 'off' });
  };

  const goAway = (on: boolean) => {
    closeMenu();
    if (on === away) return;
    mediaNow.current.away = on;
    if (on) {
      camera.cancelPending();
      beforeAway.current = { mic: micOn, cam: camOn };
      applyMedia({ mic: false, cam: false }, true);
      setOfferCallBack(false);
    } else {
      applyMedia(beforeAway.current, false);
      if (beforeAway.current.mic) setGmMuted(false);
      setBellBanner(null);
      // The GM is back from a break: offer the bell in one click (V1-SCOPE v1.1).
      if (session.isGm) setOfferCallBack(true);
    }
    setAwayState(on);
  };

  // The GM's bell rang for this page (N5): play it, also while away. Every ring after this
  // screen was made counts once.
  const rang = useRef(session.rang);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render on purpose: the ref makes each ring count once
  useEffect(() => {
    if (session.rang === rang.current) return;
    rang.current = session.rang;
    void playBell(speakerId);
    // The GM's own page rang because the GM rang: no banner there.
    if (!session.isGm) setBellBanner(session.rangAll ? 'all' : 'you');
  });

  // The GM can only turn tracks off. One update handles simultaneous commands.
  const mutes = useRef(session.mutedByGm);
  const cameraStops = useRef(session.cameraStoppedByGm);
  const [gmStoppedCamera, setGmStoppedCamera] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render on purpose: the refs make each command count once
  useEffect(() => {
    const mute = session.mutedByGm !== mutes.current;
    const stop = session.cameraStoppedByGm !== cameraStops.current;
    if (!mute && !stop) return;
    mutes.current = session.mutedByGm;
    cameraStops.current = session.cameraStoppedByGm;
    if (mute) setGmMuted(true);
    if (stop) {
      camera.cancelPending();
      setGmStoppedCamera(true);
    }
    if (away) {
      if (mute) beforeAway.current.mic = false;
      if (stop) beforeAway.current.cam = false;
    } else applyMedia({mic: !mute && micOn, cam: !stop && camOn}, false);
  });

  const switchDevice = async (kind: 'mic' | 'cam', deviceId: string) => {
    closeMenu();
    if (kind === 'cam' && session.saveData) return;
    try {
      if (kind === 'mic') {
        await mic.replace({ deviceId, clean: cleanup });
      } else if (!await replaceCamera(deviceId, false)) return;
      savePrefs(kind === 'mic' ? { micId: deviceId } : { camId: deviceId });
      bump((n) => n + 1);
    } catch (err) {
      setError(`Could not switch the ${kind === 'mic' ? 'microphone' : 'camera'}: ${(err as Error).message}`);
    }
  };

  const changeCleanup = async (on: boolean) => {
    setCleanup(on);
    savePrefs({ cleanup: on });
    try {
      // The browser applies these when the microphone is opened, so open it again.
      await mic.replace({ clean: on });
      bump((n) => n + 1);
    } catch (err) {
      setError(`Could not reopen the microphone: ${(err as Error)?.message || String(err)}`);
    }
  };

  const changeGate = (level: number | undefined) => {
    setGate(level);
    savePrefs({ gate: level });
    void mic.applyGate(level).catch((err: unknown) => setError(`Could not set the microphone sensitivity: ${(err as Error)?.message || String(err)}`));
  };

  const setVolume = (peerId: string, v: number) => {
    const next = { ...volumes, [peerId]: v };
    setVolumes(next);
    savePrefs({ volumes: next });
  };

  const peers = session.visible().sort((a, b) =>
    a.id === session.gmId ? -1 : b.id === session.gmId ? 1 : a.name.localeCompare(b.name));
  // After every render: listen to exactly the people shown, and to this page's own microphone.
  useEffect(() => {
    const tracks = new Map<string, MediaStreamTrack>();
    // Own outline: what the others actually receive. With a threshold set by hand that is
    // the sound after the threshold, not the microphone itself (GM, 2026-12-18).
    const sent = mic.sent;
    if (!watch && micOn && sent) tracks.set(id, sent);
    for (const p of peers) {
      const t = p.mic ? p.stream.getAudioTracks()[0] : undefined;
      if (t) tracks.set(p.id, t);
    }
    voices.sync(tracks);
    session.speech(voices.speaking);
  });
  const currentMic = mic.raw?.getSettings().deviceId;
  const camTrack = camera.raw;
  const currentCam = camTrack?.getSettings().deviceId;

  return {
    release, error, setError, stream, volumes, setVolume, devices, speakerId, setSpeakerId,
    hasMic, hasCam, micOn, camOn, currentMic, currentCam, camTrack, micTrack: mic.raw,
    cleanup, changeCleanup, gate, changeGate, changeData, switchingData, switchDevice,
    cameraBackground: camera.background, changeCameraBackground, changingBackground: changingBackground.current,
    toggle, enableCamera, goAway, away, peers, voices, gmMuted, setGmMuted,
    gmStoppedCamera, setGmStoppedCamera, bellBanner, setBellBanner, offerCallBack, setOfferCallBack,
  };
}

export type CallMedia = ReturnType<typeof useCallMedia>;
