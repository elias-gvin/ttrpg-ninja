// Music (N12): the GM's 🎵 menu in the bottom bar, and the small music bar everyone sees
// while music plays. The GM's page opens the source and its level here (rtc/music.ts);
// the session sends it. Players only choose what they hear: their own volume and "Mute
// for me" (V1-SCOPE v1.2: they cannot stop the music).

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { canPickSpeakers, listDevices } from '../rtc/media';
import { captureMusic, clampLevel, isMusicDevice, isOutputMonitor, MusicMix, pickMusicDevice, type MusicSource } from '../rtc/music';
import { useMusicExtension } from './musicExtension';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { Session } from '../state/session';
import { ChevronIcon, MusicIcon } from './icons';

/** Under the voices by default: music at full level drowns the table. */
const DEFAULT_VOLUME = 0.7;

/** GM: the music source, its level and the calls to start and stop it. */
export function useGmMusic(session: Session, away: boolean, fake?: boolean, game = 'TTRPG.Ninja') {
  const mix = useRef<MusicMix | null>(null);
  const external = useRef<MediaStream | null>(null);
  const [level, setLevelState] = useState(() => clampLevel(loadPrefs().musicLevel ?? 1));
  const [deviceId, setDeviceId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState<string | undefined>();
  /** The music is sent but the browser holds its sound until a click on this page (a page opened again). */
  const [held, setHeld] = useState(false);

  const close = () => {
    if (external.current === mix.current?.output) external.current = null;
    mix.current?.close();
    mix.current = null;
    setHeld(false);
    setDeviceId(undefined);
    setLabel(undefined);
  };

  const stop = async () => {
    close();
    await session.stopMusic();
  };

  const start = async (source: MusicSource, captured?: MediaStream): Promise<MusicMix | undefined> => {
    if (busy) return;
    setBusy(true);
    session.setMusicProblem(undefined);
    let input: MediaStream;
    try {
      input = captured ?? await captureMusic(source, fake);
    } catch (err) {
      setBusy(false);
      const name = (err as DOMException)?.name;
      // Closing the browser's picker is a "no", not a problem.
      if (name === 'NotAllowedError' && source.kind === 'tab') return;
      if (name === 'AbortError') return;
      const why = name === 'NotReadableError' ? 'it is in use by another program'
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'it is not there any more'
        : (err as Error)?.message || String(err);
      session.setMusicProblem(`Could not open the music source: ${why}`);
      return;
    }
    const next = new MusicMix(input, level);
    next.setPaused(away);
    // The tab was closed or "Stop sharing" was pressed, or the device went away. Listened
    // for before the wait below, and checked after it, so an end during the wait counts.
    const ended = () => input.getAudioTracks().some((t) => t.readyState === 'ended');
    for (const t of input.getAudioTracks()) {
      t.addEventListener('ended', () => {
        if (mix.current === next) void stop();
      });
    }
    if (captured) external.current = next.output;
    const ok = await session.startMusic(next.output, source.kind);
    setBusy(false);
    if (!ok) {
      if (external.current === next.output) external.current = null;
      next.close();
      return;
    }
    // The old mix's output was stopped by the room when the new stream took its place.
    mix.current?.close();
    mix.current = next;
    next.onState = () => { if (mix.current === next) setHeld(!next.running); };
    setHeld(!next.running);
    const name = input.getAudioTracks()[0]?.label ?? '';
    setLabel(source.kind === 'device' ? name : undefined);
    // The ID the browser actually opened (the one asked for, or the default input when none was).
    const opened = source.kind === 'device' ? input.getAudioTracks()[0]?.getSettings().deviceId || source.deviceId : undefined;
    setDeviceId(opened);
    if (opened) savePrefs({ musicId: opened });
    if (ended()) { void stop(); return; }
    return next;
  };

  useMusicExtension(session, game, label, input => start({ kind: 'tab' }, input), stop);

  const setLevel = (v: number) => {
    const l = clampLevel(v);
    setLevelState(l);
    savePrefs({ musicLevel: l });
    mix.current?.setLevel(l);
  };

  // ☕ Away (N5): what the GM sends is paused, as the GM's other sound is.
  useEffect(() => mix.current?.setPaused(away), [away]);
  // The table closes: let go of the source.
  useEffect(() => () => close(), []);
  // The session ended or the room dropped the stream.
  useEffect(() => {
    if (!session.musicOn && mix.current) close();
  });

  // Chromium silences the source tab during tabCapture. Monitor it here instead.
  const monitorTab = !!external.current && external.current === session.musicStream;
  return { level, setLevel, start, stop, deviceId, busy, label, held, monitorTab };
}

export type GmMusic = ReturnType<typeof useGmMusic>;

const MONITOR_WARNING = 'This is everything your computer plays, the players’ voices too: they will hear themselves. Use “TTRPG Music” or a browser tab.';

/** GM: the 🎵 button in the bottom bar and its menu. */
export function MusicMenu(p: { session: Session; music: GmMusic; inputs: MediaDeviceInfo[]; open: boolean; onOpen: () => void; onClose: () => void }) {
  const { session, music } = p;
  // Listed again whenever the menu opens: the GM may have just made the music device, and
  // a page that never opened a microphone gets names only after the first input is opened.
  const [fresh, setFresh] = useState<MediaDeviceInfo[] | null>(null);
  useEffect(() => {
    if (!p.open) return;
    let alive = true;
    void listDevices().then((d) => alive && setFresh(d.mics)).catch(() => undefined);
    return () => { alive = false; };
  }, [p.open]);
  const list = fresh ?? p.inputs;
  const on = session.musicOn;
  const suggested = pickMusicDevice(list, loadPrefs().musicId);
  const inputs = list.map((device, index) => ({ device, index }));
  const preferred = inputs.filter(({ device }) => isMusicDevice(device.label));
  const other = inputs.filter(({ device }) => !isMusicDevice(device.label));
  const current = (device: MediaDeviceInfo) => on && session.musicSource === 'device' && music.deviceId === device.deviceId;
  const pick = (source: MusicSource) => {
    p.onClose();
    void music.start(source);
  };
  const inputItem = ({ device, index }: typeof inputs[number]) => {
    const active = current(device);
    const warning = isOutputMonitor(device.label);
    return (
      <button
        key={device.deviceId || index}
        className={'item' + (active ? ' current' : '') + (!on && device.deviceId === suggested ? ' accent' : '')}
        data-act="music-device"
        data-device-id={device.deviceId}
        data-suggested={device.deviceId === suggested ? '1' : undefined}
        role="menuitemradio"
        aria-checked={active}
        disabled={music.busy}
        title={warning ? MONITOR_WARNING : undefined}
        data-music-monitor={warning ? '1' : undefined}
        onClick={() => pick({ kind: 'device', deviceId: device.deviceId })}
      >{device.label || `Input ${index + 1}`}{warning ? ' ⚠' : ''}{active ? ' ✓' : ''}</button>
    );
  };
  const name = on
    ? `Music is playing for everyone, from ${session.musicSource === 'tab' ? 'a browser tab' : 'a sound device'}. Click for the music menu`
    : 'Music for everyone: from a sound device or a browser tab';
  return (
    <div className={'split music' + (on ? ' on' : '')} onClick={(e) => e.stopPropagation()}>
      <button
        className="music-btn ico menu"
        data-act="music-menu"
        data-music={on ? session.musicSource ?? 'on' : 'off'}
        aria-haspopup="menu"
        aria-expanded={p.open}
        title={name}
        aria-label={name}
        onClick={p.onOpen}
      ><MusicIcon /><span className="caret"><ChevronIcon size={12} /></span></button>
      {p.open && (
        <div className="popover up music-menu" data-menu="music" role="menu">
          <span className="small dim menu-head">Music source</span>
          <button
            className={'item' + (on && session.musicSource === 'tab' ? ' current' : '')}
            data-act="music-tab"
            role="menuitemradio"
            aria-checked={on && session.musicSource === 'tab'}
            disabled={music.busy}
            onClick={() => pick({ kind: 'tab' })}
          >{on && session.musicSource === 'tab' ? 'Another browser tab…' : 'Browser tab…'}</button>
          {preferred.map(inputItem)}
          {!!other.length && <details className="music-other" data-music-other>
            <summary className={'item' + (other.some(({ device }) => current(device)) ? ' current' : '')} role="menuitem">
              Other audio inputs{other.some(({ device }) => current(device)) ? ' ✓' : ''}
            </summary>
            {other.map(inputItem)}
          </details>}
          <a className="item music-help" href="./guide/music/" role="menuitem" target="_blank" rel="noopener" onClick={p.onClose}>How do I share music?</a>
          {on && (
            <>
              <hr />
              <LevelSlider music={music} />
              <button className="item danger" data-act="music-stop" onClick={() => { p.onClose(); void music.stop(); }}>Stop music</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function LevelSlider({ music }: { music: GmMusic }) {
  return (
    <label className="music-level" title="How loud the music is for everyone, before their own volume">
      <span className="small">Table volume</span>
      <input type="range" min={0} max={1} step={0.05} value={music.level} data-music-level onChange={(e) => music.setLevel(Number(e.target.value))} />
    </label>
  );
}

function TrackTitle({ title }: { title: string }) {
  const viewport = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  useEffect(() => {
    const frame = viewport.current;
    const line = text.current;
    if (!frame || !line) return;
    const measure = () => setOverflow(Math.max(0, line.offsetWidth - frame.clientWidth));
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(line);
    measure();
    return () => observer.disconnect();
  }, [title]);
  const style = overflow ? {
    '--music-title-distance': `-${overflow}px`,
    '--music-title-duration': `${Math.max(4, overflow / 24 + 2)}s`,
  } as CSSProperties : undefined;
  return <span ref={viewport} className="music-title" data-overflow={overflow > 0 || undefined} style={style}>
    <span ref={text}>{title}</span>
  </span>;
}

/** Keep personal listening separate from what the table receives. */
export function MusicBar(p: { session: Session; music?: GmMusic; away: boolean; speakerId?: string }) {
  const { session } = p;
  const [volume, setVolume] = useState(() => clampLevel(loadPrefs().musicVolume ?? DEFAULT_VOLUME));
  const [muted, setMuted] = useState(() => session.isGm ? !p.music?.monitorTab : loadPrefs().musicMuted === true);
  if (!session.musicOn) return null;
  const stream = session.musicStream;
  const gm = session.isGm && p.music;
  const fromTab = session.isGm && session.musicSource === 'tab';
  const track = session.tracks?.current;
  const details = [track?.artist, track?.album].filter(Boolean).join(' · ');
  const caption = [track?.title, details].filter(Boolean).join(' — ');
  const monitor = session.isGm && !fromTab && !!p.music?.label && isOutputMonitor(p.music.label);
  return (
    <div className={gm ? 'music-bar gm' : 'music-bar'} data-music-bar data-music-playing={stream ? '1' : '0'}>
      <span className="music-name" data-music-from-tab={fromTab || undefined} title={caption || undefined}>
        {track?.artwork ? <img className="music-art" src={track.artwork} alt="" /> : <MusicIcon size={16} />}
        {caption ? <span className="music-caption" aria-live="polite">
          {track?.title ? <TrackTitle key={track.title} title={track.title} /> : <span>{details}</span>}
          {track?.title && details && <span className="dim small">{details}</span>}
        </span> : <span className="wide-only">{fromTab ? 'Tab music' : 'Music'}</span>}
      </span>
      {gm && (
        <>
          <LevelSlider music={gm} />
          <button className="quiet danger" data-act="music-stop-bar" title="Stop the music for everyone" onClick={() => void gm.stop()}>Stop</button>
          <span className="small dim">My volume</span>
        </>
      )}
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        disabled={muted}
        data-music-volume
        aria-label="Music volume for me"
        title="Music volume, on this device only"
        onChange={(e) => {
          const v = clampLevel(Number(e.target.value));
          setVolume(v);
          savePrefs({ musicVolume: v });
        }}
      />
      <button
        className={'quiet music-mute' + (muted ? ' on' : '')}
        data-act="music-mute"
        aria-pressed={muted}
        aria-label={muted ? 'Unmute music for me' : 'Mute music for me'}
        title={muted ? (fromTab && !p.music?.monitorTab ? 'Listen to the outgoing music. You may hear the tab twice.' : 'Play the music on this device')
          : 'Mute music on this device only'}
        onClick={() => {
          setMuted(!muted);
          if (!session.isGm) savePrefs({ musicMuted: !muted });
        }}
      >{muted ? '🔇' : '🔈'}<span className="wide-only">{muted ? ' Unmute for me' : ' Mute for me'}</span></button>
      {stream && (!session.isGm || !muted) && <MusicSound stream={stream} volume={volume} muted={muted || p.away} speakerId={p.speakerId} />}
      {monitor && <span className="small warn" data-music-monitor-warning title={MONITOR_WARNING}>⚠ Players will hear themselves</span>}
      {!stream && !session.isGm && <span className="small dim">connecting…</span>}
    </div>
  );
}

/** Plays the music on this page, at this person's own volume, through their chosen speakers. */
export function MusicSound(p: { stream: MediaStream; volume: number; muted: boolean; speakerId?: string }) {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (a.srcObject !== p.stream) a.srcObject = p.stream;
    // A page that was not clicked yet may not start sound: the first click starts it.
    let undo: (() => void) | undefined;
    void a.play().catch(() => {
      const again = () => { void a.play().catch(() => undefined); undo?.(); };
      window.addEventListener('pointerdown', again);
      undo = () => window.removeEventListener('pointerdown', again);
    });
    return () => undo?.();
  }, [p.stream]);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    a.volume = p.volume;
    a.muted = p.muted;
  }, [p.volume, p.muted]);
  useEffect(() => {
    const a = el.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (a && canPickSpeakers && p.speakerId) void a.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId]);
  return <audio ref={el} autoPlay data-music-sound />;
}
