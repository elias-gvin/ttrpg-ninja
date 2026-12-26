// The page behind a recording link (N2): for an OBS browser source.
//
// No join screen, no buttons, no chat, no camera or microphone of its own: it joins by
// itself and shows what the link chose. To the table it is a spectator through its own
// key (game.ts, REC); the GM's page marks it on the roster as a recorder, so nobody shows
// it or counts it, and every sending page gives it the recording quality.

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { credentials, type JoinLink, type RecChoices } from '../protocol/link';
import type { Peer } from '../rtc/room';
import { Voices } from '../rtc/voices';
import { Session, type Phase } from '../state/session';
import { BoardSlot } from './BoardSlot';
import { Stage } from './Stage';
import { useSession } from './Table';
import { enforceTheme } from './theme';
import { Tile } from './Tile';

/** After the GM ends a session, wait this long and join again, so OBS needs no reload next time. */
const REJOIN_MS = 5000;
/**
 * A join that failed (no signalling server, no network) is tried again after 5, 10, 20, 40,
 * then every 60 seconds: the page has no buttons, and OBS must not need a reload, but a
 * page left running all week must not knock on the server in a tight loop (PRD §5.2).
 */
const RETRY_MAX_MS = 60_000;

export function Recorder({ link, id, rec }: { link: JoinLink; id: string; rec: RecChoices }) {
  const [round, setRound] = useState(0);
  const [stopped, setStopped] = useState<'denied' | 'removed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fails = useRef(0);

  // No rejoin after this page is gone (OBS closed the source, or the link changed).
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  /** Join again later: after an ended session at once-ish, after a failure with back-off. */
  const again = (failed: boolean) => {
    if (timer.current) return;
    const ms = failed ? Math.min(REJOIN_MS * 2 ** fails.current, RETRY_MAX_MS) : REJOIN_MS;
    fails.current = failed ? fails.current + 1 : 0;
    timer.current = setTimeout(() => {
      timer.current = null;
      setRound((n) => n + 1);
    }, ms);
  };

  // A plain dark look whatever the device prefers: it suits a video (N2).
  useEffect(() => {
    // The plain dark look, also without this browser's own font (2026-12-19).
    enforceTheme('dark', undefined, true);
    return () => enforceTheme(undefined);
  }, []);

  if (stopped) {
    return (
      <div className="recorder" data-rec-left={stopped}>
        <p className="empty-line rec-note">This recording link does not work any more. Copy a new one from Game settings.</p>
      </div>
    );
  }
  return (
    <RecorderTable
      key={round}
      link={link}
      id={id}
      rec={rec}
      onEnded={() => again(false)}
      onFailed={() => again(true)}
      onIn={() => { fails.current = 0; }}
      onStopped={setStopped}
    />
  );
}

function RecorderTable(p: {
  link: JoinLink; id: string; rec: RecChoices;
  onEnded: () => void; onFailed: () => void; onIn: () => void; onStopped: (why: 'denied' | 'removed') => void;
}) {
  const { link, id, rec } = p;
  const session = useMemo(
    () => new Session({
      room: link.room, password: link.password, id, name: 'Recording',
      ...credentials(link), watch: true,
      // Only what the choices show or play: every sender pays for what is fetched (N2).
      rec, receive: link.receive,
    }),
    // One session for the life of this round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useSession(session);
  const [, bump] = useState(0);

  useEffect(() => {
    // No camera or microphone: an empty stream, announced like a spectator's.
    let live = true;
    void session.room.join(new MediaStream(), { mic: false, cam: false }).catch(() => {
      if (live) p.onFailed();
    });
    return () => {
      live = false;
      void session.room.leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const phase: Phase = session.phase;
  useEffect(() => {
    if (phase === 'ended') p.onEnded();
    else if (phase === 'denied' || phase === 'removed') p.onStopped(phase);
    else if (phase === 'in') p.onIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // The SDK gave up reconnecting: nothing on this page can be clicked, so start over.
  const status = session.room.status;
  useEffect(() => {
    if (status === 'failed') p.onFailed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // The speaking outline, as players see it.
  const voices = useMemo(() => new Voices(), []);
  useEffect(() => {
    voices.onChange = () => bump((n) => n + 1);
    return () => voices.close();
  }, [voices]);

  const peers = session.visible().sort((a, b) =>
    a.id === session.gmId ? -1 : b.id === session.gmId ? 1 : a.name.localeCompare(b.name));
  const shown = rec.show === 'person' ? peers.filter((x) => x.id === rec.who) : peers;
  useEffect(() => {
    const tracks = new Map<string, MediaStreamTrack>();
    if (rec.show !== 'sound' && rec.show !== 'screen' && rec.show !== 'music') {
      for (const x of shown) {
        const t = x.mic ? x.stream.getAudioTracks()[0] : undefined;
        if (t) tracks.set(x.id, t);
      }
    }
    voices.sync(tracks);
  });

  const share = session.screenStream;
  const tile = (x: Peer): ReactElement => (
    <Tile
      key={x.id}
      id={x.id}
      name={x.name}
      avatar={x.avatar}
      avatarLarge={session.bigPictureOf(x.id)}
      onWantLarge={() => session.wantBigPicture(x.id)}
      onBig={(big) => session.drawnBig(x.id, big)}
      stream={x.stream}
      mic={x.mic}
      cam={x.cam}
      link={x.link}
      away={x.away}
      big={session.bigAvatars}
      speaking={voices.speaking.has(x.id)}
      volume={rec.sound ? 1 : 0}
      muted={!rec.sound}
    />
  );

  let view: ReactElement | null = null;
  // Sound of streams that are not on the screen in this choice.
  let extra: { key: string; stream: MediaStream }[] = [];
  // The board (N10) is shown where the screen would be, always following the GM's view.
  const board = session.boardOn ? <BoardSlot session={session} follow="always" /> : undefined;
  if (rec.show === 'all') {
    view = <Stage share={share} shareName={session.gmName} shareMuted={!rec.sound} layout="auto" tiles={shown.map(tile)} board={board} />;
  } else if (rec.show === 'faces' || rec.show === 'person') {
    view = <Stage share={null} shareName="" shareMuted layout="grid" tiles={shown.map(tile)} />;
    if (rec.show === 'faces' && share) extra = [{ key: 'screen', stream: share }];
  } else if (rec.show === 'screen') {
    if (share || board) view = <Stage share={share} shareName={session.gmName} shareMuted={!rec.sound} layout="side" tiles={[]} board={board} />;
    extra = peers.map((x) => ({ key: x.id, stream: x.stream }));
  } else if (rec.show === 'sound') {
    extra = [...peers.map((x) => ({ key: x.id, stream: x.stream })), ...(share ? [{ key: 'screen', stream: share }] : [])];
  }
  // The GM's music (N12), wherever sound is on (it is not fetched for one person's link).
  const music = session.musicStream;
  if (music) extra = [...extra, { key: 'music', stream: music }];

  return (
    <div
      className="recorder"
      data-rec={rec.show}
      data-names={rec.names ? '1' : '0'}
      data-phase={phase}
      data-status={status}
      data-peers={shown.length}
    >
      {phase === 'in' ? view : session.room.newerVersionSeen || session.room.olderVersionSeen
        ? <p className="empty-line rec-note">{session.room.newerVersionSeen ? 'Refresh this OBS browser source to update.' : 'Ask the GM to reload the older table tab.'}</p>
        : session.gmRefused
        ? <p className="empty-line rec-note" data-gm-refused>This recording link cannot confirm the GM’s page. If this stays during a session, copy a new link from Game settings.</p>
        : <p className="empty-line rec-note">Recording link · waiting for the session</p>}
      {phase === 'in' && rec.sound && extra.map((s) => <Sound key={s.key} stream={s.stream} />)}
    </div>
  );
}

/** Plays a stream's sound without showing it. */
function Sound({ stream }: { stream: MediaStream }) {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (a.srcObject !== stream) a.srcObject = stream;
    void a.play().catch(() => undefined);
  }, [stream]);
  return <audio ref={el} autoPlay data-rec-sound />;
}
