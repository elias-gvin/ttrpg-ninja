import { useEffect, useRef, useState } from 'react';
import { canPickSpeakers } from '../rtc/media';
import { drawnBig } from '../rtc/quality';
import { CameraOffIcon, MicOffIcon } from './icons';
import { wantsLarge } from './avatar';

/** A steady colour per name, so a person keeps theirs between sessions. */
function hueOf(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}

export function Avatar({ name, image, size }: { name: string; image?: string; size?: 'small' | 'large' }) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  if (image) return <img className="avatar picture" src={image} alt="" data-pic={size} />;
  return (
    <span className="avatar" style={{ background: `hsl(${hueOf(name)} 25% 32%)` }} aria-hidden>
      {initial}
    </span>
  );
}

export interface TileProps {
  id: string;
  name: string;
  avatar?: string;
  stream: MediaStream | null;
  mic: boolean;
  cam: boolean;
  me?: boolean;
  link?: 'ok' | 'recovering' | 'lost';
  volume?: number;
  /** No sound from this tile at all (a recording page with sound off): muted video may always autoplay. */
  muted?: boolean;
  onVolume?: (v: number) => void;
  speakerId?: string;
  /** GM only: end this connection. */
  onRemove?: () => void;
  /** GM only: turn this person's microphone off; they can turn it on again (N5). */
  onMute?: () => void;
  onStopCamera?: () => void;
  /** ☕ Away (N5): the person stepped away. */
  away?: boolean;
  /** GM only, on an away person's tile: ring the bell for them (N5). */
  onRing?: () => void;
  /** Talking right now: the tile gets a blue outline (GM, 2026-12-17). */
  speaking?: boolean;
  /** The GM's switch: with the camera off the picture fills most of the tile. */
  big?: boolean;
  /**
   * The large version of `avatar`, once it is here (state/bigPicture.ts). Shown only while
   * the picture is drawn bigger than the small one; until then the small one is shown.
   */
  avatarLarge?: string;
  /** The picture is drawn bigger than the small one: fetch the large one. Called again while it is not here. */
  onWantLarge?: () => void;
  /**
   * The camera is shown big (at least BIG_TILE_PX wide, or `featured`) or not, on every change:
   * the person's page then keeps its full picture size for this page (2026-12-19).
   */
  onBig?: (big: boolean) => void;
  /** The person shown big whatever the width: "Speaker big" (also beside a shared screen), or the only other person. */
  featured?: boolean;
}

export function Tile(p: TileProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const hasVideo = !!p.stream?.getVideoTracks().length;
  const showVideo = hasVideo && p.cam;
  const silent = useRef(false);
  silent.current = !!(p.me || p.muted);

  // Two sizes of the chosen picture (2026-12-19): a tile that draws it bigger than the small
  // one has real pixels asks for the large one, and shows it once it is decoded, in the same
  // box, so the swap neither flickers nor moves anything. Small tiles never ask.
  const root = useRef<HTMLDivElement>(null);
  const [wantFor, setWantFor] = useState<string>();
  const want = !!p.avatar && wantFor === p.avatar;
  useEffect(() => {
    const el = root.current;
    if (!el || !p.avatar || showVideo || want) return;
    const check = () => {
      const img = el.querySelector<HTMLImageElement>('img.avatar.picture');
      if (img && wantsLarge(img.getBoundingClientRect().width, window.devicePixelRatio)) setWantFor(p.avatar);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [p.avatar, showVideo, want, p.big]);
  useEffect(() => {
    if (want && !p.avatarLarge) p.onWantLarge?.();
  });
  const [ready, setReady] = useState<string>();
  useEffect(() => {
    const url = p.avatarLarge;
    if (!want || !url || ready === url) return;
    let live = true;
    const img = new Image();
    img.src = url;
    img.decode().then(() => { if (live) setReady(url); }, () => undefined);
    return () => { live = false; };
  }, [want, p.avatarLarge, ready]);
  const large = want && !!p.avatarLarge && ready === p.avatarLarge;

  // How wide the camera is drawn: big tiles get the camera's full picture size.
  const onBig = useRef(p.onBig);
  onBig.current = p.onBig;
  const [wide, setWide] = useState(false);
  const asksBig = !!p.onBig;
  useEffect(() => {
    const el = root.current;
    if (!el || !asksBig) return;
    const check = () => setWide(drawnBig(el.getBoundingClientRect().width));
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [asksBig]);
  const bigVideo = (wide || !!p.featured) && showVideo;
  useEffect(() => {
    onBig.current?.(bigVideo);
  }, [bigVideo]);
  useEffect(() => () => onBig.current?.(false), []);
  const picture = large ? p.avatarLarge : p.avatar;

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (el.srcObject !== p.stream) el.srcObject = p.stream;
    // OBS can see the roster before any tracks arrive. Replacing a stream
    // interrupts the old play() promise, which must never mute its successor.
    if (!p.stream?.active) return;
    el.muted = silent.current;
    let current = true;
    // Browsers may refuse to start sound before the first click; the click on Join counts.
    // Where there was no click (a recording page in a normal tab), play muted rather than
    // stay black, and give the sound back on the first click.
    let undo: (() => void) | undefined;
    void el.play().catch(error => {
      if (!current || error?.name !== 'NotAllowedError' || el.muted) return;
      el.muted = true;
      void el.play().catch(() => undefined);
      const unmute = () => { el.muted = silent.current; undo?.(); };
      window.addEventListener('pointerdown', unmute);
      undo = () => window.removeEventListener('pointerdown', unmute);
    });
    return () => { current = false; undo?.(); };
  }, [p.stream]);

  // React sets "muted" only when the element is made; later changes go through here.
  useEffect(() => {
    if (video.current) video.current.muted = !!(p.me || p.muted);
  }, [p.me, p.muted]);

  useEffect(() => {
    if (video.current && !p.me) video.current.volume = p.volume ?? 1;
  }, [p.volume, p.me]);

  useEffect(() => {
    const el = video.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && canPickSpeakers && p.speakerId && !p.me) void el.setSinkId?.(p.speakerId).catch(() => undefined);
  }, [p.speakerId, p.me]);

  // Close the menu on a click elsewhere.
  useEffect(() => {
    if (!menu) return;
    const close = () => { setMenu(false); setConfirming(false); };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  return (
    <div
      ref={root}
      className={'tile' + (p.link && p.link !== 'ok' ? ' recovering' : '') + (p.speaking && p.mic ? ' speaking' : '')}
      data-speaking={p.speaking && p.mic ? '1' : undefined}
      data-big={p.big && !showVideo ? '1' : undefined}
      data-peer={p.id}
      data-me={p.me ? '1' : undefined}
      data-mic={p.mic ? '1' : '0'}
      data-cam={p.cam ? '1' : '0'}
      data-link={p.link ?? 'ok'}
      data-away={p.away ? '1' : undefined}
    >
      {/* The element stays mounted with the camera off, because it also plays the sound. */}
      <video ref={video} autoPlay playsInline muted={p.me || p.muted} className={p.me ? 'mirror' : ''} style={{ visibility: showVideo ? 'visible' : 'hidden' }} />
      {!showVideo && p.big && p.avatar && <img className="avatar-back" src={p.avatar} alt="" aria-hidden />}
      {!showVideo && <Avatar name={p.name} image={picture} size={p.avatar ? (large ? 'large' : 'small') : undefined} />}
      {p.link && p.link !== 'ok' && <div className="veil">reconnecting…</div>}
      {p.away && (
        <span className="away-badge" title={p.me ? 'You are away' : `${p.name} stepped away`}>
          ☕ Away
          {p.onRing && <button className="ring" data-act="ring" title={`Ring the bell for ${p.name}`} onClick={(e) => { e.stopPropagation(); p.onRing!(); }}>🔔 Ring</button>}
        </span>
      )}
      <span className="nameplate">
        {!p.mic && <span className="muted" title="Microphone off" role="img" aria-label="Microphone off"><MicOffIcon size={15} /></span>}
        {p.name || '…'}{p.me ? ' (you)' : ''}
      </span>
      {!p.me && p.onVolume && (
        <>
          <button className="tile-menu" aria-label={`Options for ${p.name}`} aria-expanded={menu}
            onClick={(e) => { e.stopPropagation(); setConfirming(false); setMenu(!menu); }}>⋮</button>
          {menu && (
            <div className="popover" onClick={(e) => e.stopPropagation()}>
              <label className="small">Volume, just for you
                <input type="range" min={0} max={100} value={Math.round((p.volume ?? 1) * 100)} onChange={(e) => p.onVolume!(Number(e.target.value) / 100)} />
              </label>
              {p.onMute && !confirming && (
                <button className="item" data-act="mute" disabled={!p.mic} onClick={() => { p.onMute!(); setMenu(false); }}><MicOffIcon size={16} />Mute (they can unmute)</button>
              )}
              {p.onStopCamera && !confirming && (
                <button className="item" data-act="camera-off" disabled={!p.cam} onClick={() => { p.onStopCamera!(); setMenu(false); }}><CameraOffIcon size={16} />Turn off camera</button>
              )}
              {p.onRemove && !confirming && (
                <button className="item danger" onClick={() => setConfirming(true)}>Disconnect from table…</button>
              )}
              {p.onRemove && confirming && (
                <div className="confirm small">
                  Disconnect {p.name}? They can rejoin with the same link.
                  <div className="row">
                    <button className="item danger" data-act="remove" onClick={p.onRemove}>Disconnect</button>
                    <button className="item" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
