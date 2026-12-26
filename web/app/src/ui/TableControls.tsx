import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '../state/session';
import { MusicMenu, type useGmMusic } from './Music';
import type { CallMedia } from './useCallMedia';
import { AwayIcon, BellIcon, BoardIcon, HiddenBoardIcon, PhotoIcon, SettingsIcon, CameraIcon, CameraOffIcon, ChevronIcon, LeaveIcon, MicIcon, MicOffIcon, NothingIcon, PowerIcon, ShareIcon, StopShareIcon } from './icons';

export type TableMenu = 'mic' | 'cam' | 'end' | 'away' | 'show' | 'music' | null;
interface Props {
  session: Session;
  media: CallMedia;
  gmMusic: ReturnType<typeof useGmMusic>;
  watch: boolean;
  covered: boolean;
  active: boolean;
  checking: boolean;
  open: TableMenu;
  setOpen(next: TableMenu): void;
  leave(): void;
  preview(): void;
  cameraSettings(): void;
  rail: ReactNode;
}

export function TableControls({ session, media, gmMusic, watch, covered, active, checking, open, setOpen, leave, rail, preview, cameraSettings }: Props) {
  const { micOn, camOn, hasMic, hasCam, devices, currentCam, currentMic, switchDevice, toggle,
    setOfferCallBack, away, goAway, switchingData, enableCamera } = media;
  const showName = session.screenOn
    ? 'Your screen is shared with the players. Click to change what they see'
    : session.boardHidden ? 'Board hidden. Only you can see your changes.'
    : session.boardOn
      ? 'The players see the board. Click to change what they see'
      : 'Show the players the board or a screen';

  return (
    <footer className="bottombar" inert={covered}>
      <span className="side">
        {watch && <span className="spectator" title="Everyone can see your name. You can text other spectators and the GM.">👁<span className="wide-only"> Spectator · name visible, mic and camera off</span></span>}
      </span>
      {!watch && (
        <DeviceButton
          icon={micOn && hasMic ? <MicIcon /> : <MicOffIcon />}
          name={!hasMic ? 'No microphone found' : away ? 'Microphone is off while you are away' : micOn ? 'Microphone is on. Click to mute' : 'Microphone is off. Click to unmute'}
          pick="Choose the microphone"
          on={micOn && hasMic}
          disabled={!hasMic || away}
          onToggle={() => toggle('mic')}
          open={open === 'mic'}
          onOpen={() => setOpen(open === 'mic' ? null : 'mic')}
          list={devices.mics}
          current={currentMic}
          onPick={(d) => void switchDevice('mic', d)}
          kind="mic"
        />
      )}
      {!watch && !session.saveData && (
        <DeviceButton
          icon={camOn && hasCam ? <CameraIcon /> : <CameraOffIcon />}
          action={!hasCam ? 'enable-camera' : undefined}
          name={!hasCam ? 'Start camera'  : away ? 'Camera is off while you are away' : camOn ? 'Camera is on. Click to turn it off' : 'Camera is off. Click to turn it on'}
          pick="Choose the camera and background"
          on={camOn && hasCam}
          disabled={away || switchingData || (!camOn && media.changingBackground)}
          onToggle={() => hasCam ? toggle('cam') : void enableCamera()}
          open={open === 'cam'}
          onOpen={() => setOpen(open === 'cam' ? null : 'cam')}
          list={devices.cameras}
          current={currentCam}
          onPick={(d) => void switchDevice('cam', d)}
          kind="cam"
        >
          <hr />
          <button className="item" data-act="camera-effects" disabled={switchingData || media.changingBackground}
            onClick={() => { setOpen(null); preview(); }}><PhotoIcon size={17} />Backgrounds &amp; effects…</button>
          <button className="item" data-act="camera-settings"
            onClick={() => { setOpen(null); cameraSettings(); }}><SettingsIcon size={17} />Camera settings</button>
        </DeviceButton>
      )}
      {!watch && session.phase !== 'free' && (session.isGm ? (
        <div className={'split' + (away ? ' on' : '')} data-kind="away" onClick={(e) => e.stopPropagation()}>
          <button className="split-main ico" data-act="away" aria-pressed={away} title={away ? 'You are away. Click to come back' : 'Step away for a moment'} aria-label={away ? 'You are away. Click to come back' : 'Step away for a moment'} onClick={() => goAway(!away)}><AwayIcon /></button>
          <button className="split-arrow" data-act="away-menu" aria-label="Break options" title="Break options" onClick={() => setOpen(open === 'away' ? null : 'away')}><ChevronIcon /></button>
          {open === 'away' && (
            <div className="popover up away-menu">
              <button className="item" data-act="step-away" onClick={() => goAway(!away)}><AwayIcon size={18} />{away ? "I'm back" : 'Step away'}</button>
              <button className="item" data-act="call-back" onClick={() => { setOpen(null); setOfferCallBack(false); session.callEveryoneBack(); }}><BellIcon size={18} />Break's over: call everyone back</button>
              <span className="small dim">Posts in the chat and plays a sound for everyone, even people who are away.</span>
            </div>
          )}
        </div>
      ) : (
        <button className={'away-btn ico' + (away ? ' on' : '')} data-act="away" aria-pressed={away} title={away ? 'You are away. Click to come back' : 'Step away for a moment'} aria-label={away ? 'You are away. Click to come back' : 'Step away for a moment'} onClick={() => goAway(!away)}><AwayIcon /></button>
      ))}
      {active && session.isGm && (
        // What the players see in the middle (item 73): the board, a shared screen, or nothing.
        <div className="split show" onClick={(e) => e.stopPropagation()}>
          <button
            className={'share-btn ico menu' + (session.screenOn || session.boardOn ? ' on' : '')}
            data-act="show-menu"
            data-showing={session.screenOn ? 'screen' : session.boardHidden ? 'hidden' : session.boardOn ? 'board' : 'nothing'}
            aria-haspopup="menu"
            aria-expanded={open === 'show'}
            title={showName}
            aria-label={showName}
            onClick={() => setOpen(open === 'show' ? null : 'show')}
          >
            {session.boardHidden ? <HiddenBoardIcon /> : session.boardOn ? <BoardIcon /> : <ShareIcon />}<span className="caret"><ChevronIcon size={12} /></span>
          </button>
          {open === 'show' && (
            <div className="popover up show-menu" data-menu="show" role="menu">
              {session.boardHidden ? (
                <button className="item" data-act="board-show" disabled={!session.canRevealBoard} role="menuitem"
                  onClick={() => { setOpen(null); session.setBoardHidden(false); }}>
                  <BoardIcon size={18} />Show board to players
                </button>
              ) : <button className={'item' + (session.boardLive ? ' current' : '')} data-act="board-open" disabled={session.loadingBoard} role="menuitemradio" aria-checked={session.boardLive} onClick={() => { setOpen(null); void session.openBoard(); }}><BoardIcon size={18} />Board</button>}
              <button className={'item' + (session.boardHidden ? ' current' : '')} data-act="board-private" role="menuitemradio"
                aria-checked={session.boardHidden} onClick={() => { setOpen(null); void session.openBoard('hidden'); }}>
                <HiddenBoardIcon size={18} />{session.boardHidden ? 'Board hidden' : 'Prepare board privately'}
              </button>
              <button
                className={'item' + (session.screenOn ? ' current' : '')}
                data-act="share"
                role="menuitemradio"
                aria-checked={session.screenOn}
                aria-pressed={session.screenOn}
                title={session.screenOn ? 'Stop sharing your screen' : 'Share a screen, a window or a tab with everyone'}
                onClick={() => { setOpen(null); void (session.screenOn ? session.stopShare() : session.startShare()); }}
              >{session.screenOn ? <><StopShareIcon size={18} />Stop sharing the screen</> : <><ShareIcon size={18} />Share screen</>}</button>
              <button className={'item' + (!session.screenOn && !session.boardOn ? ' current' : '')} data-act="show-nothing" role="menuitemradio" aria-checked={!session.screenOn && !session.boardOn} onClick={() => { setOpen(null); void session.showNothing(); }}><NothingIcon size={18} />Nothing</button>
              {session.boardLive && session.layer.scene && <span className="small dim">Players can draw</span>}
            </div>
          )}
        </div>
      )}
      {active && session.isGm && (
        <MusicMenu session={session} music={gmMusic} inputs={devices.mics} open={open === 'music'} onOpen={() => setOpen(open === 'music' ? null : 'music')} onClose={() => setOpen(null)} />
      )}
      {active && session.isGm ? (
        <div className="split" onClick={(e) => e.stopPropagation()}>
          <button className="leave ico wide" data-act="end" title="End the session for everyone…" aria-label="End the session for everyone…" aria-haspopup="dialog" aria-expanded={open === 'end'} onClick={() => setOpen(open === 'end' ? null : 'end')}><PowerIcon /><span>End session</span></button>
          {open === 'end' && (
            <div className="popover up confirm">
              End the session? Regular players stay at the table.
              <div className="row">
                <button className="item danger" data-act="end-yes" onClick={() => { setOpen(null); void session.end(); }}>End session</button>
                <button className="item" onClick={() => setOpen(null)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {rail}
          {session.isGm ? (
            <button className="leave ico wide" data-act="table-leave" disabled={checking} onClick={() => void session.close()}><LeaveIcon />Leave table</button>
          ) : (
            <button className="leave ico" title="Leave the table" aria-label="Leave the table" onClick={leave}><LeaveIcon /></button>
          )}
        </>
      )}
      <span className="side right">{active && session.startedAt !== null && <Timer since={session.startedAt} />}</span>
    </footer>
  );
}

/** How long the session has been going. It never pauses (GM's decision, OPEN-QUESTIONS 50). */
function Timer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return <span className="timer" title="Session time">⏱ {Math.floor(s / 3600)}:{pad(Math.floor(s / 60) % 60)}:{pad(s % 60)}</span>;
}

function DeviceButton(p: {
  icon: ReactNode;
  /** The full state in words ("Microphone is off. Click to unmute"): the tooltip and the label. */
  name: string;
  /** The words for the arrow that lists the devices. */
  pick: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
  open: boolean;
  onOpen: () => void;
  list: MediaDeviceInfo[];
  current?: string;
  onPick: (deviceId: string) => void;
  kind: 'mic' | 'cam';
  children?: ReactNode;
  action?: string;
}) {
  return (
    <div className={'split' + (p.on ? '' : ' off')} data-kind={p.kind} onClick={(e) => e.stopPropagation()}>
      <button className="split-main ico" data-act={p.action} onClick={p.onToggle} disabled={p.disabled} aria-pressed={p.on} aria-label={p.name} title={p.name}>{p.icon}</button>
      <button className="split-arrow" onClick={p.onOpen} aria-expanded={p.open} disabled={!p.children && p.list.length === 0} aria-label={p.pick} title={p.pick}><ChevronIcon /></button>
      {p.open && (
        <div className="popover up">
          {p.list.map((d, i) => (
            <button key={d.deviceId || i} className={'item' + (d.deviceId === p.current ? ' current' : '')} onClick={() => p.onPick(d.deviceId)}>
              {d.label || `Device ${i + 1}`}{d.deviceId === p.current ? ' ✓' : ''}
            </button>
          ))}
          {p.children}
        </div>
      )}
    </div>
  );
}
