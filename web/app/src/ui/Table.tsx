import { DevicePreview } from './Pickers';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { buildLink, credentials, type JoinLink } from '../protocol/link';
import { wakeBell } from '../rtc/bell';
import { ChatIcon, FilesIcon, MicIcon, MicOffIcon, SettingsIcon } from './icons';
import { TableControls, type TableMenu } from './TableControls';
import { useTableSettings } from './useTableSettings';
import { useCallMedia } from './useCallMedia';
import { keep, loadPrefs, recall, saveIdentity, savePrefs } from '../state/prefs';
import { Session, type GmSide, type GmResume, type Phase } from '../state/session';
import { tighter } from '../rtc/quality';
import { MediaSettings, VideoLimits } from './MediaSettings';
import { BoardSlot } from './BoardSlot';
import { download } from './download';
import { Chat, ChatDeliveryNotice, type DraftRecovery } from './Chat';
import { Files, PlayerFileSettings, type FilesSize } from './Files';
import type { JoinResult } from './JoinScreen';
import { MusicBar, useGmMusic } from './Music';
import { Settings } from './Settings';
import { CaptureControls } from './CaptureControls';
import { Stage } from './Stage';
import { isTouchPhone, usePhoneLayout } from './phone';
import { LowBandwidth } from './LowBandwidth';
import { useSpeaker } from './speaker';
import { Tile } from './Tile';

export type LeftReason = 'left' | 'declined' | 'denied' | 'removed' | 'ended';

interface Props {
  link: JoinLink;
  id: string;
  joined: JoinResult;
  onLeft: (reason: LeftReason) => void;
  /** GM only: another device took the table over, and this page has left it. */
  onMoved?: () => void;
  /** The GM's recovery screen outlives this table. */
  gmDraft?: { current: DraftRecovery | null };
  /** GM only: the table is open on another device and waits for the GM's decision. */
  onConflict?: () => void;
  /** Present on the GM's page. */
  gm?: GmSide;
  /** The GM's page puts its Table / Game settings switch here. */
  topSlot?: ReactNode;
  /** The GM can keep the call running behind the game settings sheet. */
  visible?: boolean;
  onFileSettings?: () => void;
  /** Lets the GM's Game settings page see who is at the table. */
  onSession?: (s: Session | null) => void;
  resume?: GmResume;
  /**
   * GM only: what was playing or shown when this page was last closed or reloaded. Music
   * from an input starts again by itself; a screen share and music from a tab need the
   * browser to ask again, so the GM is told and offered the button (2026-12-19).
   */
  stopped?: { music?: 'device' | 'tab'; sharing?: boolean };
  /** GM only: the name or picture was changed in the settings panel; it is saved with the game. */
  onProfile?: (name: string, avatar: string | undefined) => void;
}

type PanelName = 'chat' | 'settings' | 'files';
/** Which side panel was open last, per browser. */
function savedPanel(): PanelName | null {
  const v = recall('table.panel');
  if (v === 'chat' || v === 'settings' || v === 'files') return v;
  if (v === 'none') return null;
  // Before the settings panel existed, only "chat closed" was remembered.
  return recall('table.chat') === 'closed' ? null : 'chat';
}

/** Re-render whenever the session reports a change. */
export function useSession(session: Session | null): number {
  const store = useMemo(() => {
    let version = 0;
    return {
      subscribe: (notify: () => void) => session?.subscribe(() => { version++; notify(); }) ?? (() => undefined),
      get: () => version,
    };
  }, [session]);
  return useSyncExternalStore(store.subscribe, store.get);
}

export function UnsentWork({ draft, session }: { draft: DraftRecovery | null; session: Session }) {
  const unsaved = session.files.workspace.unsaved;
  const count = useSyncExternalStore(useCallback(fn => unsaved.subscribe(fn), [unsaved]), () => unsaved.notes.size);
  const { text, comment, pasted } = draft ?? {};
  if (!text && !comment && !pasted && !count) return null;
  return <>
    <p>Keep a copy of unfinished work before leaving this page.</p>
    {text && <label>Unsent draft<textarea readOnly value={text} /></label>}
    {comment && <label>Unsent spectator message<textarea readOnly value={comment} /></label>}
    {pasted && <button className="quiet" onClick={() => download(pasted, pasted.name)}>Download {pasted.name}</button>}
    {[...unsaved.notes].map(([name, note]) =>
      <label key={name}>{name} · Unsaved<textarea readOnly value={note.text} /></label>)}
  </>;
}

export function Table({ link, id, joined, onLeft, onMoved, onConflict, gmDraft, gm, topSlot, visible = true, onFileSettings, onSession, resume, stopped, onProfile }: Props) {
  const session = useMemo(
    () => new Session({
      room: link.room, password: joined.password, id, name: joined.name, avatar: joined.avatar,
      ...credentials(link),
      saveData: joined.saveData, receive: tighter(link.receive, loadPrefs().receiveLimit),
      sendLimit: loadPrefs().sendLimit, watch: link.role === 'watch', gm, ...resume, fake: link.fake,
    }),
    // One session object for the life of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useSession(session);
  const room = session.room;
  const localDraft = useRef<DraftRecovery | null>(null);
  const draftRecovery = gmDraft ?? localDraft;
  const moved = room.seatStatus === 'moved';
  const watch = link.role === 'watch';
  const [showPeople, setShowPeople] = useState(false);
  const [open, setOpen] = useState<TableMenu>(null);
  const [copied, setCopied] = useState<'yes' | 'no'>();
  // On a phone a panel covers the whole table (N13), so a player there starts at the table.
  const phone = usePhoneLayout() && !gm;
  const [panel, setPanel] = useState<PanelName | null>(() => phone ? null : savedPanel());
  const [chatSeen, setChatSeen] = useState(0);
  const media = useCallMedia({ session, joined, watch, onSession, closeMenu: () => setOpen(null) });
  const [preview, setPreview] = useState(false);
  const deviceSide = useTableSettings(session, media);
  const { layout, speakerId } = deviceSide;
  const { error, setError, stream, volumes, setVolume, hasMic, hasCam, micOn, camOn, changeData, switchingData,
    toggle, away, peers, voices, gmMuted, setGmMuted, gmStoppedCamera, setGmStoppedCamera,
    bellBanner, setBellBanner, offerCallBack, setOfferCallBack } = media;

  const bandwidth = !!link.gm && !gm ? { checked: session.saveData, disabled: switchingData, onChange: changeData } : null;
  const quickBandwidth = useMemo(() => phone && isTouchPhone(), [phone]);

  // The GM said no, removed this page, or ended the session.
  const phase: Phase = session.phase;
  useEffect(() => {
    if (phase === 'declined' || phase === 'denied' || phase === 'removed' || phase === 'ended') {
      media.release();
      onLeft(phase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // The answer to the device that took this place must be out before this page forgets its table.
  const gone = moved && room.status === 'left';
  useEffect(() => {
    if (gone) onMoved?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  // A place taken by another device waits for a decision: it must not sit behind another view.
  const conflict = !!room.seatStatus && !moved;
  useEffect(() => {
    if (conflict && !visible) onConflict?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conflict, visible]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);

  const changeProfile = (name: string, avatar: string | undefined) => {
    // The GM's name and picture live with the game; a player's with their link or browser.
    if (onProfile) onProfile(name, avatar);
    else {
      session.setProfile(name, avatar);
      saveIdentity(link, name, avatar);
    }
  };

  const copyInvite = async () => {
    const url = buildLink(location.href, { room: link.room, password: joined.password, game: link.game });
    // Never "Copied" when nothing was copied: the person would send an empty paste.
    // No clipboard at all on a page that is not served securely.
    setCopied(await (navigator.clipboard?.writeText(url) ?? Promise.reject()).then(() => 'yes' as const, () => 'no' as const));
    setTimeout(() => setCopied(undefined), 2000);
  };

  const leave = () => {
    media.release();
    onLeft('left');
  };

  const watchers = session.watchers();
  const connected = room.status === 'connected';

  const checking = session.checking || (connected && phase === 'waiting' && session.gmPresent && !link.guest && !watch);
  const active = phase === 'in' && !checking && session.startedAt !== null;
  const idle = phase === 'in' && !checking && !active;
  const resuming = active && session.startedAt === resume?.startedAt;
  const hasChat = phase !== 'free';
  const chatCount = session.chatView().length;
  const chatOpen = hasChat && panel === 'chat';
  useEffect(() => {
    if (chatOpen) setChatSeen(chatCount);
  }, [chatOpen, chatCount]);
  const unread = chatOpen ? 0 : Math.max(0, chatCount - chatSeen);
  // 📁 Files in two sizes (the GM, 2026-12-19): over the middle of the table, or in the side
  // panel. The person's choice is kept per device; while a screen or the board is shown they
  // open at the side, so what the table looks at is not covered without being asked.
  const [filesWide, setFilesWide] = useState(() => (loadPrefs().filesSize ?? 'wide') === 'wide');
  const showing = active && (!!session.screenStream || session.boardOn);
  const wasShowing = useRef(showing);
  useEffect(() => {
    // Something starts being shown (the GM opened a board file, a screen share began): the files step aside for it.
    if (showing && !wasShowing.current) setFilesWide(false);
    wasShowing.current = showing;
  }, [showing]);
  const keepFiles = session.files.available;
  const filesOpen = panel === 'files' && keepFiles;
  const wideFiles = filesOpen && filesWide && !phone;
  // One element holds the files, moved between the middle and the side panel, so a size
  // switch keeps the open note, its undo steps and its saving as they are (as the board does in Stage).
  const [filesHome] = useState(() => {
    const d = document.createElement('div');
    d.className = 'files-home';
    return d;
  });
  const holdFiles = useCallback((el: HTMLDivElement | null) => {
    if (el && filesHome.parentNode !== el) el.appendChild(filesHome);
  }, [filesHome]);
  const filesSize = (s: FilesSize) => {
    setFilesWide(s === 'wide');
    savePrefs({ filesSize: s });
  };
  // A note whose save failed: a red dot on the 📁 icon, seen even with the files closed (the GM: failures louder).
  const { unsaved, uploads, rejected, historyWarning } = session.files.workspace;
  const [seenCopies, seen] = useState(0);
  useEffect(() => { if (filesOpen) seen(session.files.workspace.incoming); }, [filesOpen, session.files.workspace.incoming]);
  const filesAlert = unsaved.anyTroubled ? 'A note is NOT saved' : uploads.anyFailed || rejected ? 'A file was NOT added'
    : session.files.personal?.error || session.files.copies?.error || session.files.backup?.error || historyWarning;
  const filesHint = filesAlert || (session.files.waitingForStorage ? 'Choose storage to receive a file'
    : session.files.copies?.offers.length ? 'Someone sent you a file' : session.files.copies?.declined.length ? 'A file you sent was rejected'
    : session.files.backup?.conflicts.length ? 'A file differs from your backup' : session.files.backup?.missing.length ? 'Your backup has files that are not here'
    : seenCopies < session.files.workspace.incoming ? 'New file received' : '');
  const filesLabel = (filesOpen ? 'Hide the files' : 'Files and notes') + (filesHint ? ' · ' + filesHint : '');

  // One panel at a time; clicking the lit icon closes it (UI.md §2c).
  const [showStorage, setShowStorage] = useState(false);
  const togglePanel = (name: PanelName, storage = false) => {
    setShowStorage(storage);
    const next = panel === name ? null : name;
    keep('table.panel', next ?? 'none');
    if (next === 'files') setFilesWide((loadPrefs().filesSize ?? 'wide') === 'wide' && !showing);
    setPanel(next);
  };
  const openFileSettings = (target?: 'recovery') => {
    togglePanel('settings', true);
    if (target === 'recovery') requestAnimationFrame(() => {
      const recovery = document.querySelector<HTMLElement>('[data-settings] [data-backup] > summary');
      recovery?.focus();
      recovery?.scrollIntoView({ block: 'start' });
    });
  };
  const cameraSettings = () => {
    if (panel !== 'settings') togglePanel('settings');
    requestAnimationFrame(() => {
      const button = document.querySelector<HTMLElement>('[data-settings] [data-act=preview-camera]');
      button?.focus();
      button?.scrollIntoView({ block: 'center' });
    });
  };
  // On a phone an open panel covers the table (N13). The table behind it is then inert, so
  // a screen reader or Tab cannot wander into what is hidden, and Esc goes back to it.
  const phonePanel = phone && panel && (panel !== 'chat' || chatOpen) && (panel !== 'files' || keepFiles) ? panel : null;
  useEffect(() => {
    if (!phonePanel) return;
    const onKey = (e: KeyboardEvent) => {
      // A picture shown over the panel closes first (its own Esc).
      if (e.key !== 'Escape' || document.querySelector('.overlay')) return;
      keep('table.panel', 'none');
      setPanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phonePanel]);
  const share = active ? session.screenStream : null;
  // The GM away with a screen share running (review of N5): the picture stays (the table
  // keeps its map or handout), but the share's sound (a tab's music, a video) is paused
  // until the GM is back, as everything else of the GM is. Also for a share started while away.
  useEffect(() => {
    if (!session.isGm || !share) return;
    for (const t of share.getAudioTracks()) t.enabled = !away;
  }, [away, share, session.isGm]);
  // Music (N12): on the GM's page the source and the level sent; everyone gets the bar.
  const gmMusic = useGmMusic(session, away, link.fake, link.game);
  // Back after the page closed (2026-12-19): music from an input again by itself; a share or tab music, one line with the button.
  const [lostShare, setLostShare] = useState(!!stopped?.sharing);
  const [showRecovery, setShowRecovery] = useState(true);
  const [lostTabMusic, setLostTabMusic] = useState(stopped?.music === 'tab');
  const musicTried = useRef(false);
  useEffect(() => {
    if (!resuming || !session.isGm || musicTried.current || stopped?.music !== 'device' || room.status !== 'connected') return;
    musicTried.current = true;
    const deviceId = loadPrefs().musicId;
    if (deviceId) void gmMusic.start({ kind: 'device', deviceId });
    else setLostTabMusic(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.status, resuming]);
  useEffect(() => { if (session.screenOn) setLostShare(false); }, [session.screenOn]);
  useEffect(() => { if (session.musicOn) setLostTabMusic(false); }, [session.musicOn]);
  const candidates = peers.map(p => p.id);
  if (!watch) candidates.push(id);
  const bigId = useSpeaker(layout === 'speaker', candidates, voices.speaking, session.gmId === id ? undefined : session.gmId);

  // The icon rail: beside the panels on a wide screen, in the bottom bar on a phone (N13).
  const rail = (
    <nav className="rail">
      {hasChat && (
        <button className={'rail-btn' + (chatOpen ? ' on' : '')} data-act="chat-toggle" aria-pressed={chatOpen} title={chatOpen ? 'Hide the chat' : 'Show the chat'} aria-label={(chatOpen ? 'Hide the chat' : 'Show the chat') + (unread > 0 ? `, ${unread} unread` : '')} onClick={() => togglePanel('chat')}>
          <ChatIcon />{unread > 0 && <span className="badge" data-unread={unread}>{unread > 99 ? '99+' : unread}</span>}
        </button>
      )}
      {keepFiles && (
        <button className={'rail-btn' + (filesOpen ? ' on' : '')} data-act="files-toggle" aria-pressed={filesOpen} title={filesLabel} aria-label={filesLabel} onClick={() => togglePanel('files')}>
          <FilesIcon />{filesHint && <span className={filesAlert ? 'badge bad' : 'badge'} data-files-trouble={filesAlert ? '1' : undefined} title={filesHint}>{filesAlert ? '!' : '↓'}</span>}
        </button>
      )}
      <span className="grow" />
      <button className={'rail-btn' + (panel === 'settings' ? ' on' : '')} data-act="settings-toggle" aria-pressed={panel === 'settings'} title={panel === 'settings' ? 'Hide my settings' : 'My settings'} aria-label={panel === 'settings' ? 'Hide my settings' : 'My settings'} onClick={() => togglePanel('settings')}><SettingsIcon /></button>
    </nav>
  );

  let hint: string | null = null;
  if (room.status === 'connecting' && !error) hint = 'Connecting…';
  else if (connected && phase !== 'waiting' && !session.checking && peers.length === 0) hint = 'Nobody else is here yet.';

  const compact = phone && session.saveData && !showPeople;
  const recent = compact && !session.boardOn && !share ? session.chatView().slice(-4).filter(it =>
    !it.boundary && !it.to && !it.spectators && !it.error && (it.text || it.roll)) : [];
  const speakers = [ ...(!watch && voices.speaking.has(id) ? ['You'] : []),
    ...peers.filter(p => voices.speaking.has(p.id)).map(p => p.name) ].join(', ');
  const tiles = [
          ...(watch ? [] : [<Tile key={id} id={id} name={session.selfName} avatar={session.selfAvatar} avatarLarge={session.selfAvatarLarge} stream={stream} mic={micOn && hasMic} cam={camOn && hasCam} speaking={voices.speaking.has(id)} big={session.bigAvatars} away={away} me />]),
          ...peers.map((p) => (
            <Tile
              key={p.id}
              id={p.id}
              name={p.name}
              avatar={p.avatar}
              avatarLarge={session.bigPictureOf(p.id)}
              onWantLarge={session.saveData ? undefined : () => session.wantBigPicture(p.id)}
              featured={(layout === 'speaker' && p.id === bigId) || (layout !== 'speaker' && peers.length === 1 && !share && !session.boardOn)}
              onBig={session.saveData ? undefined : (big) => session.drawnBig(p.id, big)}
              stream={p.stream}
              mic={p.mic}
              away={p.away}
              muted={away}
              big={session.bigAvatars}
              cam={!session.saveData && p.cam}
              link={p.link}
              speaking={voices.speaking.has(p.id)}
              volume={volumes[p.id] ?? 1}
              onVolume={(v) => setVolume(p.id, v)}
              speakerId={speakerId}
              onRemove={session.isGm ? () => session.remove(p.id) : undefined}
              onStopCamera={session.isGm ? () => session.stopCamera(p.id) : undefined}
              onMute={session.isGm ? () => session.mute(p.id) : undefined}
              onRing={session.isGm && p.away ? () => session.ring(p.id) : undefined}
            />
          )),
        ];
  if (room.seatStatus) {
    const busy = room.seatStatus === 'switching';
    const retry = room.seatStatus === 'retry';
    return <div className="center"><div className="card narrow" data-seat-status={room.seatStatus}>
      <h1>{moved ? 'You switched to another device' : gm ? 'The table is already open on another device' : 'Continue on this device?'}</h1>
      {moved ? <p>This device left the table. Your files and pending sends stay here.</p> : <>
        {room.seatStatus === 'incompatible' && <p className="warn" role="alert">These devices use incompatible versions. Save drafts, reload the older tab, then try again.</p>}
        {retry && <p className="warn" role="alert">Couldn’t confirm the switch. Check the other device and try again.</p>}
        {busy ? <p role="status">Contacting the other device…</p> : gm ? <>
          <p>Hosting will move here. Players stay in the session. Show the board, share your screen and start music again here.</p>
          <p className="warn">This computer uses its own campaign folder. If you brought only game.json, your files, player backups, board and logs stayed behind.</p>
        </> : <>
          <p>Your other device will leave the table. Your files and pending sends stay there.</p>
          {session.files.backup && <p>Open Files here to restore available GM backups.</p>}
        </>}
        <div className="form">
          <button className="primary" disabled={busy} onClick={() => void room.switchHere()}>{gm ? 'Continue hosting here' : 'Continue here'}</button>
          <button disabled={busy} onClick={leave}>Cancel</button>
        </div>
        {retry && !room.canRecoverSeat && <>
          <p>{gm ? 'If the other device is offline, opening here without a handover ends its session for players.' : 'If the other device is offline, you can try joining again.'}</p>
          <button onClick={() => void room.retrySeat()}>{gm ? 'Open without handover' : 'Try joining again'}</button>
        </>}
      </>}
      <UnsentWork draft={draftRecovery.current} session={session} />
    </div></div>;
  }
  return (
    <div className={'table' + (phone ? ' phone' : '')} data-status={room.status} data-phase={phase} data-session={checking ? 'checking' : active ? 'active' : idle ? 'idle' : undefined} data-peers={peers.length} data-away={away ? '1' : undefined} data-rang={session.rang}>
      <header className="topbar">
        <span className="game">{link.game ?? 'TTRPG.Ninja'}</span>
        {watchers > 0 && <details className="spectator-list" data-spectators={watchers}>
          <summary className="small" aria-label={`Show ${watchers} spectators`}>👁 {watchers}<span className="wide-only"> {watchers === 1 ? 'spectator' : 'spectators'}</span></summary>
          <div className="popover down"><b>Spectators</b>{session.spectators().map(p => <div key={p.id}>{p.name}</div>)}</div>
        </details>}
        {/* Reset local monitoring on each new GM source, including tab-to-tab switches. */}
        {active && (!session.saveData || session.allowMusic) && (
          <MusicBar key={session.isGm ? session.musicStream?.id : undefined}
            session={session} music={session.isGm ? gmMusic : undefined} away={away} speakerId={speakerId} />
        )}
        <span className="grow" />
        {bandwidth && (quickBandwidth || session.saveData) && <LowBandwidth action="save-data" {...bandwidth} />}
        {session.capture && <CaptureControls capture={session.capture} session={session} active={active} />}
        {topSlot}
        {/* A free room has no GM page to hand out links. */}
        {phase === 'free' && <button className="quiet" onClick={() => void copyInvite()}>{copied === 'yes' ? 'Copied ✓' : copied === 'no' ? 'Could not copy' : '⧉ Copy invite link'}</button>}
      </header>

      {active && room.relay && (room.relay.issue || room.relay.state !== 'direct') && <div className="data-sources" role="status">
        {room.relay.issue || 'GM camera relay · ' + room.relay.state}
        {room.relay.state !== 'direct' && <button onClick={() => room.relay?.stop()}>Return to direct video</button>}
      </div>}
      {session.saveData && active && (session.screenOn || session.musicOn) && <div className="data-sources">
        {session.screenOn && <button data-act="data-screen" onClick={() => session.requestSource('screen')}>{session.allowScreen ? 'Pause screen' : 'View screen'}</button>}
        {session.musicOn && <button data-act="data-music" onClick={() => session.requestSource('music')}>{session.allowMusic ? 'Pause music' : 'Listen to music'}</button>}
      </div>}
      {room.status === 'reconnecting' && <div className="banner">Connection to the room was lost. Reconnecting… People you already see stay connected.</div>}
      {room.status === 'failed' && <div className="banner bad">Could not reconnect to the room. <button className="quiet" onClick={() => location.reload()}>Reload</button></div>}
      {room.versionMismatch === 'older-version' && <div className="banner">Someone is using an outdated version. Ask them to save their drafts and refresh their table tab.</div>}
      {room.versionMismatch === 'newer-version' && <div className="banner">An update is available. Save your drafts before refreshing. <button className="quiet" onClick={() => location.reload()}>Refresh to update</button></div>}
      {session.gmRefused && <div className="banner bad" role="alert" data-gm-refused>The GM’s page could not be confirmed with your invitation. If this stays after the GM has joined, ask the GM for a new link.</div>}
      {!chatOpen && <ChatDeliveryNotice session={session} />}
      {session.isGm && !!session.joinRequests.length && (
        <div className="join-requests" aria-live="polite">
          {session.joinRequests.map(request => (
            <div className="table-state" key={request.id}>
              <strong>{request.name}</strong>
              <span>{request.role === 'watch' ? 'Spectator' : 'Guest player'} wants to join</span>
              <button className="primary" onClick={() => session.decideJoin(request, true)}>Admit</button>
              <button onClick={() => session.decideJoin(request, false)}>Decline</button>
            </div>
          ))}
        </div>
      )}
      {(checking || idle) && (
        <div className="table-state" role="status">
          <strong>{checking ? 'Checking session…' : 'Session not started'}</strong>
          {idle && session.isGm && <button className="primary" data-act="table-start" onClick={() => session.start()}>Start session</button>}
          {idle && !session.canAskGm && <span data-gm-away>{session.gmPresent ? 'Reconnecting to GM…' : 'GM offline'}</span>}
        </div>
      )}
      {connected && active && (session.gmQuiet || !session.canAskGm) && session.gmPresent && (
        <div className="banner" role="status" data-gm-quiet={session.gmQuiet || undefined}>
          Reconnecting to GM…{session.gmQuiet && ' The screen and the music stay. Chat and dice wait until the GM’s page is heard again.'}
        </div>
      )}
      {connected && active && !session.gmPresent && (
        <div className="banner" role="status" data-gm-away data-gm-warning={session.gmWarning || undefined}>
          <b>GM disconnected.</b>{' '}
          {session.gmWarning
            ? 'The session will end within five minutes unless the GM returns. Regular players stay at the table.'
            : 'The session ends after 30 minutes without the GM.'}
          {!link.guest && !watch && ' Calls, public chat, open rolls and files still work.'}
        </div>
      )}
      {error && <div className="banner bad">{error} <button className="quiet" onClick={() => setError(undefined)}>Dismiss</button></div>}
      {resuming && session.isGm && showRecovery && (
        <div className="banner" role="status" data-chat-recovery>
          Session resumed. Players can restore public messages and open rolls.{' '}
          {session.logSaved ? 'The log may have gaps while you were away.' : 'Unsaved attachments and blind rolls may be missing.'}{' '}
          <button className="quiet" onClick={() => setShowRecovery(false)}>Dismiss</button>
        </div>
      )}
      {resuming && session.isGm && lostShare && !session.screenOn && (
        <div className="banner" data-share-lost>
          Your share stopped when the page closed.{' '}
          <button className="quiet" data-act="share-again" onClick={() => { setLostShare(false); void session.startShare(); }}>Share again</button>{' '}
          <button className="quiet" onClick={() => setLostShare(false)}>Dismiss</button>
        </div>
      )}
      {active && session.isGm && gmMusic.held && session.musicOn && (
        // A click anywhere lets it play (MusicMix); this button is simply the obvious place to click.
        <div className="banner" data-music-held>
          🎵 Your music is back, but the players hear silence until you click on this page: the browser asks for a click after a page is opened.{' '}
          <button className="quiet" data-act="music-play">Let it play</button>
        </div>
      )}
      {resuming && session.isGm && lostTabMusic && !session.musicOn && (
        <div className="banner" data-music-lost>
          Your music stopped when the page closed.{' '}
          <button className="quiet" data-act="music-again" onClick={(e) => { e.stopPropagation(); setLostTabMusic(false); setOpen('music'); }}>Choose the music again</button>{' '}
          <button className="quiet" onClick={() => setLostTabMusic(false)}>Dismiss</button>
        </div>
      )}
      {active && session.shareProblem && <div className="banner bad" data-share-problem>{session.shareProblem}</div>}
      {active && session.musicProblem && <div className="banner bad" data-music-problem>{session.musicProblem} <button className="quiet" onClick={() => session.setMusicProblem(undefined)}>Dismiss</button></div>}
      {gmStoppedCamera && !camOn && (
        <div className="banner" role="status">The GM turned your camera off. You can turn it back on. <button className="quiet" onClick={() => setGmStoppedCamera(false)}>OK</button></div>
      )}
      {gmMuted && !micOn && (
        <div className="banner" data-gm-muted>The GM muted you. You can turn your mic on again when you need it. <button className="quiet" onClick={() => setGmMuted(false)}>OK</button></div>
      )}
      {bellBanner && (
        <div className="banner" data-bell-banner={bellBanner} onClick={() => { wakeBell(); setBellBanner(null); }}>
          {bellBanner === 'all' ? '🔔 The GM is calling everyone back' : '🔔 The GM is calling you'}{' '}
          <button className="quiet" data-act="bell-ok">OK</button>
        </div>
      )}
      {offerCallBack && !away && (
        <div className="banner" data-call-back-offer>
          Welcome back. Call everyone back?{' '}
          <button className="quiet" data-act="call-back-yes" onClick={() => { session.callEveryoneBack(); setOfferCallBack(false); }}>🔔 Call everyone back</button>{' '}
          <button className="quiet" onClick={() => setOfferCallBack(false)}>Not now</button>
        </div>
      )}

      <div className="middle">
      <div className="stage" inert={!!phonePanel}>
      {/* Above the tiles, not over them: the person's own camera picture made it hard to read (GM, 2026-12-16). */}
      {connected && phase === 'waiting' && !checking && (
        <div className="not-started" data-waiting="1">
          {session.awaitingApproval ? <b>Waiting for GM approval…</b> : link.guest || watch ? <>
            <b>Waiting for the session</b>
            <span>You can join once the GM starts the session.</span>
          </> : <>
            <b>Waiting for the GM</b>
            <span>This invitation needs the GM at the table. Ask for a fresh personal link to join without the GM.</span>
          </>}
        </div>
      )}

      {away && (
        <div className="away-veil" data-away-veil>
          <div className="away-card">
            <b>☕ You're away</b>
            <span>Mic and camera are off. Everything is silent except the GM's 🔔 bell. You can still read and write in the chat.</span>
            {session.isGm && share && <span>Your screen share stays on, without its sound, until you are back.</span>}
            <button className="primary" data-act="back" onClick={() => media.goAway(false)}>I'm back</button>
            <span className="small dim">Mic and camera return to how they were.</span>
          </div>
        </div>
      )}
      {phone && session.saveData && showPeople && <button className="quiet" onClick={() => setShowPeople(false)}>Back to voice view</button>}
      <Stage
        share={share}
        shareName={session.gmName}
        shareMuted={session.isGm || away}
        speakerId={speakerId}
        layout={layout}
        phone={phone}
        voiceStrip={compact}
        files={wideFiles ? holdFiles : undefined}
        big={bigId}
        hint={hint}
        board={active && session.boardOn ? <BoardSlot session={session} /> : undefined}
        tiles={compact ? [<div key="voice" className="voice-summary" data-voice-summary>
          <div className="voice-meter" title={speakers}>{speakers || 'Voice only'}</div>
          <button className="quiet" onClick={() => setShowPeople(true)}>People ({tiles.length})</button>
          {!session.boardOn && !share && <button className="voice-chat" onClick={() => togglePanel('chat')}>
            {recent.map(it => <span key={it.id}><b>{it.name}</b> {it.text ?? ('🎲 ' + (it.roll?.total ?? 'Hidden roll'))}</span>)}
            <strong>Open chat and rolls →</strong>
          </button>}
          <div hidden>{tiles}</div>
        </div>] : tiles}
      />
      </div>
      {/* On a phone a panel covers the table (N13); this closes it again. */}
      {phonePanel && !watch && hasMic && !away && (
        <button className="panel-mic" data-act="panel-mic" aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'} onClick={() => toggle('mic')}>
          {micOn ? <MicIcon /> : <MicOffIcon />}
        </button>
      )}
      {phonePanel && (
        <button className="panel-close" data-act="panel-close" aria-label="Close and go back to the table" title="Back to the table (Esc)" onClick={() => togglePanel(phonePanel)}>✕</button>
      )}
      <Chat recovery={draftRecovery} open={chatOpen} session={session} me={id} watch={watch} />
      {/* Files and notes (N11): the GM, and players with their own link; not guests or spectators. */}
      {filesOpen && createPortal(<Files session={session} onSettings={onFileSettings ?? openFileSettings} size={wideFiles ? 'wide' : 'side'} onSize={phone ? undefined : filesSize} onClose={() => togglePanel('files')} />, filesHome)}
      {filesOpen && !wideFiles && <div className="files-side" ref={holdFiles} />}
      {visible && panel === 'settings' && (
        <Settings
          bandwidth={bandwidth && <LowBandwidth action="settings-data" {...bandwidth} />}
          media={<MediaSettings session={session} watch={watch}>
            <details className="file-options media-options">
              <summary>Video limits on this device</summary>
              <VideoLimits watch={watch} />
            </details>
          </MediaSettings>}
          files={session.files.personal ? <PlayerFileSettings session={session} expanded={showStorage} /> : null}
          watch={watch}
          isGm={session.isGm}
          name={session.selfName}
          avatar={session.selfAvatar}
          onProfile={changeProfile}
          profileKey={'profile:' + id}
          {...deviceSide}
          enforcedTheme={session.enforcedTheme}
          enforcedCustom={session.customTheme}
          role={session.isGm ? 'GM' : watch ? 'spectator' : link.guest ? 'guest player' : link.gm ? 'player' : 'free room (no GM)'}
        />
      )}
      {!phone && rail}
      </div>

      {preview && <DevicePreview devices={deviceSide} close={() => setPreview(false)} />}
      <TableControls preview={() => setPreview(true)} cameraSettings={cameraSettings} session={session} media={media} gmMusic={gmMusic} watch={watch} covered={!!phonePanel}
        active={active} checking={checking} open={open} setOpen={setOpen} leave={leave} rail={phone && rail} />
    </div>
  );
}
