// One long sheet per game. The sidebar links to the main sections only.
//
// Order from the top: the workspace (the folder all games live in), the game (a drop-down
// of the games in that folder), then the game's settings as cards. The GM's own name,
// picture, microphone, camera, sound, layout and theme use the same components as the
// settings panel at the table (ui/Pickers.tsx), so the two look and behave alike.

import { features } from '../config';
import { PRIORITIES, priority, type Priority } from '../rtc/bandwidth';
import { MediaSettings } from './MediaSettings';
import { BACKUP_FILES, BACKUP_MEGABYTES, backupLimit, backupOverview, cleanBackupSettings, type BackupSettings, type SeatBackup } from '../state/backup';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { gameFromFile, guestLink, newGame, newGuestKey, newPlayer, playerLink, REC, recordingLink, savesLog, type Game, type Player } from '../state/game';
import { fileMessage, FileWorkspace } from '../state/fileWorkspace';
import { allowed, cleanName, freeName, GM_FILES, FilesHost, kindOf, limitFor } from '../state/files';
import { sizeText } from '../state/chat';
import { loadPrefs, savePrefs } from '../state/prefs';
import { audioOnlySource, buildLink, parseLink, randomId, type RecChoices, type RecShow } from '../protocol/link';
import { listDevices, type Devices } from '../rtc/media';
import { AUDIO_KBPS, audioQuality, BIG_TILE_PX, bigTileFull, QUALITIES, RECORDING_QUALITIES, type RecordingQuality, type AudioQuality, type Quality, type VideoRequest } from '../rtc/quality';
import type { Session } from '../state/session';
import { folderAccessSupported, type Store } from '../state/store';
import { download } from './download';
import { BASES, READY_TINTS, tintOf } from './colors';
import type { LayoutPref } from './layout';
import { useLiveDevices } from './liveDevices';
import { AccentPicker, accentOfTheme, BackgroundPicker, DeviceSettings, FontPicker, LayoutPicker, ResetLook, ScaleRow, ThemePicker } from './Pickers';
import { ProfileBlock } from './Profile';
import { ReportProblem } from './Report';
import { applyTheme, baseFor, clampScale, enforceTheme, fontOf, ownBackground, type FontId, type ThemePref } from './theme';
import { Avatar } from './Tile';
import { useSession } from './Table';

type SaveGame = (game: Game) => Promise<boolean>;

interface Props {
  store: Store;
  games: Game[];
  current: Game | null;
  jumpToFiles?: { current: boolean };
  issuing: boolean;
  /** The game whose table is open right now, if any. */
  liveGameId: string | null;
  session: Session | null;
  error?: string;
  onDismissError: () => void;
  onSelect: (id: string) => void;
  onSave: SaveGame;
  onRemove: (game: Game) => Promise<void>;
  /** Add a game.json from another machine (G27). 'exists': a game with its ID is here, ask before `replace`. Throws with the reason. */
  onAddGame: (text: string, replace: boolean) => Promise<Game | 'exists'>;
  onChangeFolder: () => Promise<void>;
  onOpenTable: (start: boolean) => void;
  onLeaveTable: () => void;
  onResetLinks: SaveGame;
}

const base = () => location.origin + location.pathname;

const sections = {
  people: 'People',
  files: 'Files & Storage',
  you: 'Profile',
  devices: 'Audio & Video',
  look: 'Appearance',
  quality: 'Call Quality',
  recording: 'Recording & Logs',
  game: 'Manage Game',
};
const NAV = Object.keys(sections) as (keyof typeof sections)[];

export function GameSettings(p: Props) {
  const { store, games, current: game } = p;
  useSession(p.session);
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(games.length === 0);
  const [removing, setRemoving] = useState(false);
  const [streamsOpen, setStreamsOpen] = useState(false);
  const [here, pin] = useHere(!!game && !creating);
  const readOnly = store.frozen(creating ? undefined : game?.id);
  const liveHere = !!game && p.liveGameId === game.id;
  const otherLive = p.liveGameId !== null && !liveHere;

  useEffect(() => {
    if (games.length === 0) setCreating(true);
  }, [games.length]);

  useEffect(() => {
    if (!picker) return;
    const close = () => setPicker(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [picker]);

  const create = async (name: string) => {
    const g = newGame(name);
    if (!await p.onSave(g)) return;
    p.onSelect(g.id);
    setCreating(false);
  };

  // A jump must be seen (the worry with one long page): scroll there, and outline the place for a moment.
  const go = (anchor: string) => {
    pin(anchor);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-anchor="${anchor}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.setAttribute('data-flash', '');
      setTimeout(() => el.removeAttribute('data-flash'), 1600);
    });
  };

  useEffect(() => {
    if (p.jumpToFiles?.current) {
      p.jumpToFiles.current = false;
      go('files');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a jump is asked for once; `go` is new on every render and reads only the page
  }, [p.jumpToFiles]);

  const sheet = !!game && !creating;
  const folderBlocked = !folderAccessSupported ? 'This browser cannot choose folders.'
    : p.liveGameId !== null ? 'Leave the table to change folders.' : '';
  return (
    <div className="settings-page" inert={p.issuing} aria-busy={p.issuing}>
      <header className="topbar">
        {/* The folder is the workspace for all games, so it sits above any one game (GM, 2026-12-16 and 12-18):
            changing it changes the list of games below. */}
        <span className="workspace" data-section="storage">
          <span className="label">Workspace</span>
          <span className="mono" title="The folder where all games and settings are saved. The browser only tells a page the folder's name, not its full path.">{store.folderName}/</span>
          <span className="faint small ws-count">· {games.length} {games.length === 1 ? 'game' : 'games'}</span>
          <span className="grow" />
          {folderBlocked && <span className="dim small ws-reason">{folderBlocked}</span>}
          <button className="ws-btn" data-act="workspace-change" disabled={!!folderBlocked}
            title={folderBlocked || `Storage format v${store.formatVersion}`}
            onClick={() => void p.onChangeFolder()}>Change folder…</button>
          <a className="small" href="./guide/" target="_blank" rel="noreferrer">Guide</a>
        </span>
      </header>
      {/* One bar for the game (board version 12): its name is the drop-down, then who you are, the state of the session and its buttons. */}
      {sheet && (
        <div className="gs-bar">
          {/* A drop-down, not a strip of buttons: a strip breaks past four or five games (GM, 2026-12-18). */}
          <div className="picker" onClick={(e) => e.stopPropagation()}>
            <button className="picker-btn" data-act="picker" onClick={() => setPicker(!picker)}>{game.name} ▾</button>
            {picker && (
              <div className="popover down">
                <span className="label pop-head">GAMES IN THIS WORKSPACE</span>
                {games.map((g) => (
                  <button key={g.id} className={'item' + (g.id === game.id ? ' current' : '')} onClick={() => { p.onSelect(g.id); setPicker(false); }}>
                    {g.name}{g.id === game.id ? ' ✓' : ''}{g.id === p.liveGameId ? ' · at table' : ''}
                  </button>
                ))}
                <hr />
                <button className="item accent" data-act="new-game" disabled={store.readOnly} onClick={() => { setCreating(true); setPicker(false); }}>+ New game</button>
              </div>
            )}
          </div>
          <span className="gs-tag">GM</span>
          <span className="grow" />
          <SessionButtons key={game.id} liveHere={liveHere} otherLive={otherLive} readOnly={readOnly} session={liveHere ? p.session : null} onOpen={p.onOpenTable} onLeave={p.onLeaveTable} />
        </div>
      )}
      <div className="gs">
        {sheet && (
          <nav className="gs-nav" aria-label="Places on this page">
            {NAV.map(id => (
              <button key={id} className="gs-nav-top" data-nav={id}
                aria-current={here === id ? 'location' : undefined} onClick={() => go(id)}>
                {sections[id]}
              </button>
            ))}
            <ReportProblem role="GM (Game settings)" />
          </nav>
        )}
        <main className="settings">
          {p.error && <div className="banner bad">{p.error} <button className="quiet" onClick={p.onDismissError}>Dismiss</button></div>}
          {store.misplaced.map(m => (
            <div className="banner" key={m.folder} data-misplaced={m.folder}>
              The folder <span className="mono">games/{m.folder}/</span> holds the game “{m.name}”, but it must be named <span className="mono">{m.id}</span>. Rename the folder, then reload the page.
            </div>
          ))}
          {game?.rekeyed && !creating && !readOnly && (
            <div className="banner bad" role="alert" data-rekeyed>
              <strong>This game has a new key.</strong> Its file had none on {new Date(game.rekeyed).toLocaleDateString()}, so a new one was made. Links you sent earlier may not accept this page as the GM. Copy every link again and send it out, also to OBS.
              {' '}<button className="quiet" data-act="rekeyed-ok" onClick={() => void p.onSave({ ...game, rekeyed: undefined })}>I have sent new links</button>
            </div>
          )}
          {readOnly && (
            <div className="banner">
              {store.readOnly ? `This folder was saved by a newer version of the app (format ${store.formatVersion}).` : 'This game was saved by a newer version of the app.'} It is shown read-only here so nothing gets damaged. Reload the page to get the current version.
            </div>
          )}

          {/* While a new game is being named, the current one is out of the picture (GM, 2026-12-17). */}
          {creating && <div className="title-row"><h1>{games.length ? 'New game' : 'Welcome to TTRPG.Ninja'}</h1></div>}

          {creating && <NewGame first={games.length === 0} onCreate={create} onCancel={games.length ? () => setCreating(false) : undefined} />}
          {creating && !store.readOnly && <AddGameFile onAdd={p.onAddGame} onAdded={() => setCreating(false)} />}
          {removing && game && (
            <RemoveGame
              game={game}
              onCancel={() => setRemoving(false)}
              onRemove={async () => { await p.onRemove(game); setRemoving(false); }}
            />
          )}

          {sheet && (
            <>
              <Card id="people">
                <Players key={game.id} game={game} store={store} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
                <Guests key={game.id} game={game} readOnly={readOnly} onSave={p.onSave} />
                <PrivateMessages game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="files">
                <GmStorage session={liveHere ? p.session : null} key={game.id} store={store} game={game} readOnly={readOnly} />
                {features.backup && <Backups key={'backups-' + game.id} store={store} game={game} readOnly={readOnly} onSave={p.onSave} />}
              </Card>

              <Card id="you" sub="This game">
                <You game={game} fallbackName={store.gmName} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="devices" sub="This device">
                <DevicesCard key={game.id} live={liveHere} />
                <MediaSettings session={liveHere ? p.session : null} />
              </Card>

              <Card id="look">
                {/* Keyed by game: a colour pick still waiting to be saved goes to its own game when another is opened. */}
                <Look key={game.id} game={game} readOnly={readOnly} tableOpen={p.liveGameId !== null} onSave={p.onSave} />
              </Card>

              <Card id="quality" sub="For everyone at the table">
                <CallQuality game={game} readOnly={readOnly} onSave={p.onSave} />
              </Card>

              <Card id="recording" sub="OBS links are watch-only and invisible to the table."
                action={!readOnly && <ResetRecordingLinks key={game.id} game={game} onSave={p.onSave} />}>
                <Recording key={game.id} game={game} session={liveHere ? p.session : null} readOnly={readOnly} open={streamsOpen} onOpen={setStreamsOpen} onSave={p.onSave} />
                <GameLog game={game} readOnly={readOnly} session={liveHere ? p.session : null} onSave={p.onSave} />
              </Card>

              <Card id="game">
                <WholeGame key={game.id} game={game} store={store} readOnly={readOnly} live={liveHere} onSave={p.onSave} onReset={() => p.onResetLinks(game)} onRemove={() => setRemoving(true)} />
              </Card>
            </>
          )}
          <div className={sheet ? "gs-mobile-report" : undefined}><ReportProblem role="GM (Game settings)" /></div>
        </main>
      </div>
    </div>
  );
}

/**
 * Which entry of the left list is "here" (GM, 2026-12-18 14:42: the list should highlight
 * the part you are looking at). The window scrolls; the place whose top has passed nearest
 * under the top of the window wins, and at the very bottom the last section wins, so a short
 * last section can still be reached. A click pins its entry at once and holds it while the
 * page glides there; the first scroll after the glide has stopped is the person's own, and
 * the list follows the page again.
 */
function useHere(on: boolean): [string, (key: string) => void] {
  const [here, setHere] = useState<string>(NAV[0]);
  const pinned = useRef<{ key: string; settled: boolean } | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = () => {
    if (quiet.current) clearTimeout(quiet.current);
    quiet.current = setTimeout(() => { if (pinned.current) pinned.current.settled = true; }, 180);
  };
  useEffect(() => {
    if (!on) return;
    const spy = () => {
      if (pinned.current) {
        if (!pinned.current.settled) return settle();
        pinned.current = null;
      }
      const line = 90;
      const doc = document.documentElement;
      let now = NAV[0];
      if (window.scrollY + window.innerHeight >= doc.scrollHeight - 2 && window.scrollY > 0) now = NAV[NAV.length - 1];
      else {
        for (const k of NAV) {
          const el = document.querySelector(`[data-anchor="${k}"]`);
          if (el && el.getBoundingClientRect().top <= line) now = k;
        }
      }
      setHere(now);
    };
    spy();
    window.addEventListener('scroll', spy, { passive: true });
    window.addEventListener('resize', spy);
    return () => { window.removeEventListener('scroll', spy); window.removeEventListener('resize', spy); };
  }, [on]);
  useEffect(() => () => { if (quiet.current) clearTimeout(quiet.current); }, []);
  const pin = (key: string) => {
    pinned.current = { key, settled: false };
    setHere(key);
    settle();
  };
  return [here, pin];
}

function Card(p: { id: keyof typeof sections; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="gs-card" data-card={p.id} data-anchor={p.id}>
      <div className="gs-card-head">
        <h2>{sections[p.id]}</h2>
        {p.action}
      </div>
      {p.sub && <div className="faint small">{p.sub}</div>}
      {p.children}
    </div>
  );
}

function SessionButtons(p: {
  liveHere: boolean; otherLive: boolean; readOnly: boolean; session: Session | null;
  onOpen: (start: boolean) => void; onLeave: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const checking = p.liveHere && (!p.session || p.session.checking);
  const active = !checking && p.session?.startedAt != null;
  // A table on a read-only game could save neither its players, its board nor its log.
  const blocked = p.otherLive || p.readOnly;
  const disabled = p.otherLive ? 'Leave the other table first' : p.readOnly ? 'Reload to update the app first' : undefined;
  if (active && asking) return (
    <span className="end-ask">
      <span className="small">End the session? Regular players stay at the table.</span>
      <button onClick={() => setAsking(false)}>Cancel</button>
      <button className="danger-btn solid" data-act="end-session-yes" onClick={() => { setAsking(false); void p.session?.end(); }}>End session</button>
    </span>
  );
  return (
    <span className="end-ask">
      <span className={'gs-state' + (active ? ' live' : '')} role="status">
        {checking ? 'Checking session…' : active ? '● Session is on' : 'Session not started'}
      </span>
      {active ? (
        <button className="danger-btn start-btn" data-act="end-session" onClick={() => setAsking(true)}>End session</button>
      ) : p.liveHere && (
        <button data-act="leave-table" disabled={!!p.session?.checking} onClick={p.onLeave}>Leave table</button>
      )}
      {p.liveHere ? (
        <button className={active ? 'primary start-btn' : ''} data-act="go-table" onClick={() => p.onOpen(false)}>Go to the table →</button>
      ) : (
        <button data-act="join-table" disabled={blocked} title={disabled ?? 'Meet regular players without starting the session'} onClick={() => p.onOpen(false)}>Join table</button>
      )}
      {!checking && !active && (
        <button className="primary start-btn" data-act="start-session" disabled={blocked} title={disabled} onClick={() => p.onOpen(true)}>Start session</button>
      )}
    </span>
  );
}

function NewGame(p: { first: boolean; onCreate: (name: string) => Promise<void>; onCancel?: () => void }) {
  const [name, setName] = useState('');
  return (
    <form className="rowbox form" data-section="new-game" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void p.onCreate(name); }}>
      <span className="label">{p.first ? 'CREATE YOUR FIRST GAME' : 'NEW GAME'}</span>
      <input className="grow" autoFocus value={name} maxLength={60} placeholder="Name of the game, for example Samosbor 2" onChange={(e) => setName(e.target.value)} />
      <button className="primary small-btn" disabled={!name.trim()}>Create</button>
      {p.onCancel && <button type="button" className="quiet" onClick={p.onCancel}>Cancel</button>}
    </form>
  );
}

/** A game.json saved on another machine becomes a game here, in the folder named after its ID (G27). */
function AddGameFile(p: { onAdd: Props['onAddGame']; onAdded: () => void }) {
  // The text of a file whose game is already here: replacing waits for a yes.
  const [asking, setAsking] = useState<string>();
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const add = async (text: string, replace: boolean) => {
    setError('');
    setAsking(undefined);
    try {
      if (await p.onAdd(text, replace) === 'exists') setAsking(text);
      else p.onAdded();
    } catch (e) {
      // A file with the right outline and broken parts fails deeper, with words meant for a programmer.
      setError(e instanceof TypeError ? 'This file is not a game.json of this app.' : (e as Error)?.message || String(e));
    }
  };
  return (
    <details className="gs-add-file" data-section="add-game-file">
      <summary>Advanced · Transfer GM access only</summary>
      <span className="small dim">Import people, links and settings. For files, backups, the board and logs, copy the whole campaign folder and reload.</span>
      <button type="button" className="quiet" onClick={() => picker.current?.click()}>Import game.json…</button>
      <input ref={picker} type="file" accept=".json,application/json" hidden data-act="add-game-file"
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void file.text().then(text => add(text, false), () => setError('Could not read the file.'));
        }} />
      {asking && (
        <div className="banner" role="alert" data-add-game="exists">
          The game “{gameFromFile(asking).name}” is already in this folder. Replace its people, links and settings with those from the file? Its files, backups, board and logs stay.
          {' '}<button data-act="add-game-replace" onClick={() => void add(asking, true)}>Replace</button>
          {' '}<button className="quiet" onClick={() => setAsking(undefined)}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="warn-text" data-add-game="error">{error}</p>}
    </details>
  );
}

/** "Are you sure?": removing a game ends all of its links, so it must not happen by a slip. */
function RemoveGame(p: { game: Game; onCancel: () => void; onRemove: () => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const n = p.game.players.length;
  return (
    <div className="overlay" onClick={p.onCancel}>
      <form
        className="card narrow dialog"
        role="dialog"
        aria-label="Remove game"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim() !== p.game.name) return;
          setBusy(true);
          p.onRemove().catch((err: Error) => { setError(err.message); setBusy(false); });
        }}
      >
        <h1>Remove “{p.game.name}”?</h1>
        <p className="dim">
          This removes the game and its {n} {n === 1 ? 'player' : 'players'} from this list. People who still hold personal links may continue to meet in the old room.
        </p>
        <p className="dim">
          Its files are not erased: they are moved to the “removed” folder inside your storage folder, in case this was a mistake.
        </p>
        <label className="stack">Type the game’s name to confirm
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={p.game.name} />
        </label>
        {error && <div className="warn">{error}</div>}
        <div className="row end">
          <button type="button" onClick={p.onCancel}>Cancel</button>
          <button className="danger-btn solid" data-act="remove-game-yes" disabled={busy || typed.trim() !== p.game.name}>Remove game</button>
        </div>
      </form>
    </div>
  );
}

/** The GM's name and picture in this game: the same rows as "You in this game" in the settings panel. */
function You(p: { game: Game; fallbackName: string; readOnly: boolean; onSave: SaveGame }) {
  const name = p.game.gmName || p.fallbackName;
  return (
    <section className="set" data-section="start">
      <ProfileBlock
        draftKey={'profile:' + p.game.gmId}
        saved={{ name, avatar: p.game.gmAvatar }}
        onSave={async (x) => {
          if (!await p.onSave({ ...p.game, gmName: x.name, gmAvatar: x.avatar })) throw new Error('Profile not saved');
        }}
        readOnly={p.readOnly}
        hooks="gm"
      />
    </section>
  );
}

function LinkOptions({ text, inMenu, defaultQuality }: { text: string; inMenu?: boolean; defaultQuality?: RecordingQuality }) {
  const box = useRef<HTMLDialogElement>(null);
  const [receive, request] = useState<VideoRequest>();
  const link = parseLink(new URL(text).hash);
  if (!link || (link.rec && audioOnlySource(link.rec.show))) return null;
  const preset = receive ?? defaultQuality;
  const custom = buildLink(text, { ...link, receive: preset });
  return <>
    <button className={inMenu ? "item" : "quiet small"} data-act="link-options" onClick={() => box.current?.showModal()}>{inMenu ? "Link options…" : "Options…"}</button>
    <dialog className="board-files" ref={box} onClick={e => e.stopPropagation()}>
      <div className="stack">
        <h2>{link.rec ? 'Recording link' : 'Invitation settings'}</h2>
        <small>{link.rec ? 'This copy keeps its own preset. Call follows the table’s video quality.'
          : 'Only this copy changes. Existing links and live sources stay the same.'}</small>
        <label>Receive video
          <select value={preset ?? ''} onChange={e => request(e.target.value as VideoRequest || undefined)}>
            {link.rec ? RECORDING_QUALITIES.map(q => <option key={q.id} value={q.id}>{q.label}</option>) : <>
              <option value="">Follow game settings</option>
              {QUALITIES.filter(q => q.id !== 'auto').map(q => <option key={q.id} value={q.id}>Up to {q.label}</option>)}
            </>}
          </select>
        </label>
        <small>Senders and network conditions can reduce quality. Keep this link private.</small>
        <div className="row end"><button onClick={() => box.current?.close()}>Close</button><CopyButton text={custom} custom /></div>
      </div>
    </dialog>
  </>;
}

function CopyButton({ text, path, custom, obs }: { text: string; path?: boolean; custom?: boolean; obs?: boolean }) {
  const [result, setResult] = useState<{ text: string; ok: boolean }>();
  useEffect(() => {
    if (!result?.ok) return;
    const t = setTimeout(() => setResult(undefined), 1500);
    return () => clearTimeout(t);
  }, [result]);
  const copy = async () => {
    setResult(undefined);
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };
  return (
    <>
      <button type="button" className="quiet" data-link={path || custom ? undefined : text} data-custom-link={custom ? text : undefined} onClick={copy}>
        {result?.text === text && result.ok ? 'Copied ✓' : path ? 'Copy path' : obs ? 'Copy OBS link' : 'Copy link'}
      </button>
      {result?.text === text && !result.ok && (
        <label className="manual-copy small" role="alert">
          Copy failed. Select and copy manually.
          <input readOnly value={text} onFocus={e => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

function status(p: Player, session: Session | null): { text: string; live: boolean } {
  // Only "in the session" is shown (GM, 2026-12-16: "never joined yet" and dates are
  // excessive). lastSeen is still saved with the player.
  return session?.roster.has(p.id) ? { text: session.startedAt === null ? 'at the table' : 'in the session', live: true } : { text: '', live: false };
}

function GmStorage(p: { game: Game; store: Store; readOnly: boolean; session: Session | null }) {
  const { game } = p;
  const path = `games/${game.id}/files/${GM_FILES}/`;
  const [note, setNote] = useState<string>();
  const openFolder = async () => {
    try {
      const picked = await p.store.showFolder(game.id, GM_FILES);
      if (!picked.length) return;
      // Use the table's writer when open. Browse also works before joining the table.
      const host = new FilesHost(p.store.filesOf(game.id));
      const files = p.session?.workspace ?? new FileWorkspace(() => ({ host, who: GM_FILES, gm: true }), () => {});
      const here = new Map((await files.fileList()).map(f => [f.name, f]));
      const taken = [...here.keys()];
      const said: string[] = [];
      let added = 0;
      for (const file of picked) {
        const same = here.get(file.name);
        if (same && same.bytes === file.size && same.at === file.lastModified) continue;
        const clean = cleanName(file.name);
        if (!allowed(clean, true)) { said.push(`“${file.name}” is not a supported file.`); continue; }
        const limit = limitFor(kindOf(clean)!, true);
        if (file.size > limit) { said.push(`“${file.name}” is ${sizeText(file.size)}. The limit is ${sizeText(limit)}.`); continue; }
        const dot = clean.lastIndexOf('.');
        const name = freeName(clean.slice(0, dot), clean.slice(dot + 1), taken);
        try {
          await files.fileWrite(name, file);
          taken.push(name);
          added++;
          if (name !== clean) said.push(`Saved “${clean}” as “${name}”.`);
        } catch (e) {
          said.push(`“${file.name}” could not be saved. ${fileMessage(e, name)}`);
        }
      }
      if (added && p.session) await files.refresh();
      setNote([added ? `Added ${added} ${added === 1 ? 'file' : 'files'}.` : '', ...said].join(' ').trim());
    } catch (e) {
      setNote(`Could not open the folder. ${fileMessage(e)}`);
    }
  };

  return <>
    <div className="gs-path">
      <code>{path}</code><CopyButton text={path} path />
      {!p.readOnly && 'showOpenFilePicker' in window && <button className="set-step" data-act="open-folder" onClick={openFolder}>Browse…</button>}
    </div>
    {!p.readOnly && 'showOpenFilePicker' in window && <p className="small dim">Files selected elsewhere are copied here.</p>}
    {note && <p role="status">{note}</p>}
    <p className="banner no-backup" role="note" data-no-backup>
      <strong>Back up your campaign folder.</strong> Your files, board, logs and any player backups live here.
      The app has no automatic backup for the GM. Keep a private copy of <code>games/{game.id}/</code>.
    </p>
  </>;
}

/**
 * The players' backups in this game's folder (F17). The GM sees who backs up, how much and
 * when, and chooses whether to take backups and how much room a seat gets. The app never
 * opens the files: they are ordinary files, and the folder is the GM's.
 */
function Backups(p: { game: Game; store: Store; readOnly: boolean; onSave: SaveGame }) {
  const { game } = p;
  const [seats, setSeats] = useState<SeatBackup[] | null>();
  useEffect(() => {
    let live = true;
    const read = () => backupOverview(p.store.backupsOf(game.id)).then(
      list => { if (live) setSeats(list); }, () => { if (live) setSeats(null); },
    );
    void read();
    // Backups arrive while the table is open: the list follows without a reload.
    const timer = setInterval(read, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [p.store, game.id]);
  const limit = backupLimit(game.backup);
  const change = (next: BackupSettings) => {
    // Only choices that differ from the defaults are written into the game file.
    void p.onSave({ ...game, backup: cleanBackupSettings({ ...game.backup, ...next }) });
  };
  return <div className="gs-backups" data-backups>
    <b>Backups of players’ files</b>
    <p className="small dim">
      While you and a permanent player are both at the table, files they back up go to <code>games/{game.id}/backups/</code>, one folder per seat.
      You can read these files in that folder. The app shows only who backs up and how much.
      A deleted file is kept for 30 days, up to 100 per seat, and one earlier version of each file is kept too.
      Both use extra space. Turning this off stops new uploads. Players can still restore existing backups.
    </p>
    <label><input type="checkbox" data-act="backups-take" checked={!game.backup?.off} disabled={p.readOnly}
      onChange={e => change({ off: e.target.checked ? undefined : true })} /> Take backups in this game</label>
    <label>Room for each seat{' '}
      <select data-set="backup-megabytes" value={limit.bytes / 1_000_000} disabled={p.readOnly}
        onChange={e => change({ megabytes: Number(e.target.value) })}>
        {BACKUP_MEGABYTES.map(n => <option key={n} value={n}>{n >= 1000 ? n / 1000 + ' GB' : n + ' MB'}</option>)}
      </select>{' '}
      <select data-set="backup-files" value={limit.files} disabled={p.readOnly}
        onChange={e => change({ files: Number(e.target.value) })}>
        {BACKUP_FILES.map(n => <option key={n} value={n}>{n} files</option>)}
      </select>
    </label>
    {seats === null && <p role="alert">Couldn’t read the backup list. Check folder access and the backup index for each seat. Retrying…</p>}
    {seats && (seats.length ? <ul className="gs-backup-seats">
      {seats.map(s => <li key={s.seat} data-backup-seat={s.seat}>
        <b>{game.players.find(pl => pl.id === s.seat)?.name ?? 'A seat that is no longer in the game'}</b>
        <span>{s.files} {s.files === 1 ? 'file' : 'files'} · {sizeText(s.bytes)}</span>
        <span className="dim">{s.last ? 'last backup ' + new Date(s.last).toLocaleString() : 'no backup yet'}</span>
      </li>)}
    </ul> : <p className="small dim" data-backup-none>No backups yet.</p>)}
  </div>;
}

/**
 * "Are you sure?" for an action that cuts people off: what happens, Cancel, then the action.
 * One click on the action is enough: it is off while the action runs.
 */
function Ask(p: { act: string; section?: string; children: ReactNode; yes: string; onYes: () => unknown; onNo: () => void }) {
  const [busy, setBusy] = useState(false);
  const yes = async () => {
    setBusy(true);
    try {
      await p.onYes();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="gs-ask" data-section={p.section ?? p.act} onKeyDown={(e) => { if (e.key === 'Escape') p.onNo(); }}>
      <span className="grow small">{p.children}</span>
      <button autoFocus disabled={busy} onClick={p.onNo}>Cancel</button>
      <button className="danger-btn solid" data-act={`${p.act}-yes`} disabled={busy} onClick={() => void yes()}>{p.yes}</button>
    </div>
  );
}

function Players(p: { game: Game; store: Store; readOnly: boolean; session: Session | null; onSave: SaveGame }) {
  const { game } = p;
  const [menu, setMenu] = useState<string | null>(null);
  /** The seat whose link or place is about to go, until the GM says yes or no. */
  const [asking, setAsking] = useState<{ id: string; what: 'new-link' | 'remove-player' } | null>(null);
  const [adding, setAdding] = useState('');
  const set = (players: Player[]) => p.onSave({ ...game, players });
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  return (
    <section data-section="players">
      <div className="set-title">Permanent seats</div>
      <p className="small dim">Personal links work during and between sessions.</p>
      <div className="list">
        <div className="line-wrap">
          <div className="line" data-gm-row>
            <Avatar name={game.gmName || p.store.gmName} image={game.gmAvatar} />
            <span className="name-fixed">{game.gmName || p.store.gmName}</span>
            <span className="status small">You</span>
          </div>
        </div>
        {game.players.map((pl) => {
          const st = status(pl, p.session);
          return (
            <div className="line-wrap" key={pl.id}>
              <div className="line" data-player={pl.name}>
                <Avatar name={pl.name} />
                <input
                  className="name"
                  defaultValue={pl.name}
                  key={pl.name}
                  disabled={p.readOnly}
                  maxLength={40}
                  aria-label="Player name"
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== pl.name) void set(game.players.map((x) => (x.id === pl.id ? { ...x, name } : x)));
                    else e.target.value = pl.name;
                  }}
                />
                <span className={'status small' + (st.live ? ' live' : '')}>{st.live ? '● ' : ''}{st.text}</span>
                <span className="grow" />
                <CopyButton text={playerLink(base(), game, pl)} />
                {p.readOnly && <LinkOptions text={playerLink(base(), game, pl)} />}
                {!p.readOnly && (
                  <div className="picker" onClick={(e) => e.stopPropagation()}>
                    <button className="quiet" aria-label={`More for ${pl.name}`} onClick={() => setMenu(menu === pl.id ? null : pl.id)}>⋮</button>
                    {menu === pl.id && (
                      <div className="popover down right">
                        <LinkOptions text={playerLink(base(), game, pl)} inMenu />
                        <hr />
                        <button className="item" data-act="new-link" onClick={() => { setAsking({ id: pl.id, what: 'new-link' }); setMenu(null); }}>
                          ↻ Replace personal link…
                        </button>
                        <button className="item danger" data-act="remove-player" onClick={() => { setAsking({ id: pl.id, what: 'remove-player' }); setMenu(null); }}>
                          Remove the seat for {pl.name}…
                        </button>
                        <div className="small dim">Offline players learn about either change when they reconnect.</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {asking?.id === pl.id && asking.what === 'new-link' && (
                <Ask act="new-link" yes="Replace link" onNo={() => setAsking(null)}
                  onYes={async () => { await set(game.players.map((x) => (x.id === pl.id ? { ...x, key: randomId(12) } : x))); setAsking(null); }}>
                  The old link stops working. Send the new link to {pl.name}. The seat and its backups stay the same.
                </Ask>
              )}
              {asking?.id === pl.id && asking.what === 'remove-player' && (
                <Ask act="remove-player" yes="Remove the seat" onNo={() => setAsking(null)}
                  onYes={async () => { await set(game.players.filter((x) => x.id !== pl.id)); setAsking(null); }}>
                  The link for {pl.name} stops working. Existing backups stay in your folder. A new seat with the same name cannot restore them.
                </Ask>
              )}
            </div>
          );
        })}
        {game.players.length === 0 && <div className="faint small">No player seats yet.</div>}
      </div>
      {!p.readOnly && (
        <form className="form add" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { void set([...game.players, newPlayer(adding)]); setAdding(''); } }}>
          <input value={adding} maxLength={40} placeholder="New player’s name" aria-label="New player’s name" onChange={(e) => setAdding(e.target.value)} />
          <button data-act="add-player" disabled={!adding.trim()} title="Creates a link for this player. It stays the same for every session, so you send it once.">Add player</button>
        </form>
      )}
    </section>
  );
}

function Guests(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  const { game } = p;
  const [replaced, setReplaced] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  /** The link about to be replaced, until the GM says yes or no. */
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);
  const rows = [
    { id: 'guest', title: 'Guest player', text: 'Can talk, chat and roll dice.' },
    { id: 'watch', title: 'Spectator', text: 'Can watch, listen and chat with spectators and the GM. Names are visible to everyone.' },
  ];
  return (
    <section data-section="guests" data-anchor="guests">
      <div className="set-title">Guest and spectator links</div>
      <label className="inline">
        <input type="checkbox" checked={!!game.approveGuests} disabled={p.readOnly}
          onChange={e => void p.onSave({ ...game, approveGuests: e.target.checked ? true : undefined })} />
        Require GM approval for guests and spectators
      </label>
      <div className="list">
        {rows.map((row) => {
          const g = game.guestLinks.find((x) => x.id === row.id);
          if (!g) return null;
          return (
            <Fragment key={row.id}>
            <div className="line" data-guest={row.id}>
              <span className="link-title">{row.title}</span>
              <span className="faint small grow">{replaced === row.id ? 'Replaced ✓ the old link is off, copy the new one.' : row.text}</span>
              <CopyButton text={guestLink(base(), game, g)} />
              {p.readOnly && <LinkOptions text={guestLink(base(), game, g)} />}
              {!p.readOnly && (
                <div className="picker" onClick={(e) => e.stopPropagation()}>
                  <button className="quiet" aria-label={`More for the ${row.title.toLowerCase()} link`} onClick={() => setMenu(menu === row.id ? null : row.id)}>⋮</button>
                  {menu === row.id && (
                    <div className="popover down right">
                      <LinkOptions text={guestLink(base(), game, g)} inMenu />
                      <hr />
                      {/* Behind the menu as on a player's row: it is rare, and it cuts off everyone who has the link. */}
                      <button className="item" data-act="new-guest-link" onClick={() => { setMenu(null); setReplaced(null); setAsking(row.id); }}>
                        ↻ Replace link…
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            {asking === row.id && (
              <Ask act="new-guest-link" yes="Replace link" onNo={() => setAsking(null)} onYes={async () => {
                const saved = await p.onSave(newGuestKey(game, row.id));
                setAsking(null);
                if (!saved) return;
                setReplaced(row.id);
                setTimeout(() => setReplaced(null), 2500);
              }}>
                Everyone who has the {row.title.toLowerCase()} link now is cut off at once. You then send the new one.
              </Ask>
            )}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

const SHOW: { id: RecShow; label: string }[] = [
  { id: 'all', label: 'Full table' },
  { id: 'faces', label: 'Faces' },
  { id: 'screen', label: 'Board or shared screen' },
  { id: 'person', label: 'One person' },
  { id: 'sound', label: 'Sound only' },
  { id: 'music', label: 'Music only' },
];

/** Full table, separate streams and custom OBS sources share one recording key. */
function ResetRecordingLinks({ game, onSave }: { game: Game; onSave: SaveGame }) {
  const box = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 5000);
    return () => clearTimeout(timer);
  }, [done]);

  return (
    <div className="gs-rec-reset">
      {done && <span className="small set-enforced" role="status">Links reset. Update your OBS sources.</span>}
      <button className="danger-btn small" data-act="new-rec-link" onClick={() => box.current?.showModal()}>
        Reset all recording links…
      </button>
      <dialog className="board-files" ref={box} aria-labelledby="reset-recording-title">
        <div className="stack">
          <h2 id="reset-recording-title">Reset all recording links?</h2>
          <p>All existing OBS links will stop working, including separate streams. You’ll need to update the URLs in OBS.</p>
          <p>Player, guest and spectator links stay the same.</p>
          <div className="row end">
            <button onClick={() => box.current?.close()}>Cancel</button>
            <button className="danger-btn solid" data-act="new-rec-link-yes" onClick={async () => {
              box.current?.close();
              setDone(await onSave(newGuestKey(game, REC)));
            }}>Reset recording links</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

function RecordingActions({ text, fullTable, defaultQuality }: { text: string; fullTable?: boolean; defaultQuality: RecordingQuality }) {
  return (
    <div className="gs-rec-actions">
      <CopyButton text={text} obs={fullTable} />
      <LinkOptions text={text} defaultQuality={defaultQuality} />
    </div>
  );
}

function ActiveRecordings({ session, game }: { session: Session; game: Game }) {
  const sources = [...session.roster.values()].flatMap(({ id, rec, liveVideo }) => {
    if (!rec) return [];
    const source = session.recordingSource(id);
    if (source?.show && audioOnlySource(source.show)) return [];
    const who = source?.who;
    const name = who === game.gmId ? 'GM' : game.players.find(x => x.id === who)?.name;
    const title = source?.show === 'person' && name ? name
      : SHOW.find(s => s.id === source?.show)?.label ?? 'OBS';
    return [{ id, title, liveVideo }];
  });
  return <>{sources.map(({ id, title, liveVideo }) => {
    const duplicate = sources.some(s => s.id !== id && s.title === title);
    const label = title + (duplicate ? ' · ' + id.slice(-5) : '');
    const mode = session.room.recordingVideo(id);
    const apply = (value?: RecordingQuality) => {
      const choice = RECORDING_QUALITIES.find(x => x.id === value);
      const action = choice ? 'Switch to ' + choice.label : 'Restore link settings';
      if (window.confirm(action + ' for “' + label + '”? This changes the recording immediately.'))
        session.updateRecordingSource(id, value);
    };
    return (
      <QualityRow<RecordingQuality> key={id} name={'obs-video-' + id} label={'Live · ' + label}
        value={mode === 'high' ? undefined : mode} choices={RECORDING_QUALITIES} disabled={false} onPick={apply}
        hint={liveVideo
          ? <>Until disconnect. <button className="quiet small" onClick={() => apply()}>Restore link settings</button></>
          : mode === 'high' ? 'The link limits video to High.' : 'Change for this connection only.'} />
    );
  })}</>;
}

/** Full table first, then the optional individual streams and custom source builder. */
function Recording(p: { game: Game; session: Session | null; readOnly: boolean; open: boolean; onOpen: (open: boolean) => void; onSave: SaveGame }) {
  const { game } = p;
  const [rec, setRec] = useState<RecChoices>({ show: 'all', names: true, sound: true });
  // Guests get a new ID on every visit, so only the GM and listed players can be picked.
  const people = [{ id: game.gmId, name: game.gmName ? `${game.gmName} (GM)` : 'GM' }, ...game.players.map((x) => ({ id: x.id, name: x.name }))];
  const who = rec.who && people.some((x) => x.id === rec.who) ? rec.who : people[0].id;
  const audioOnly = audioOnlySource(rec.show);
  const defaultQuality = game.recQuality ?? 'best';
  const choices: RecChoices = {
    ...rec, who: rec.show === 'person' ? who : undefined,
    sound: audioOnly || rec.sound, names: !audioOnly && rec.names,
  };
  const link = recordingLink(base(), game, choices);
  const everything = recordingLink(base(), game, { show: 'all', names: true, sound: true });
  const streams: { key: string; name: string; what: string; choices: RecChoices }[] = [
    { key: 'screen', name: 'Board or shared screen', what: 'follows the GM, no sound', choices: { show: 'screen', names: false, sound: false } },
    { key: 'faces', name: 'Faces', what: 'all cameras with names, no sound', choices: { show: 'faces', names: true, sound: false } },
    { key: 'music', name: 'Music only', what: 'no voices or shared audio', choices: { show: 'music', names: false, sound: true } },
    { key: 'sound', name: 'Sound only', what: 'voices, music and shared audio, no picture', choices: { show: 'sound', names: false, sound: true } },
    ...people.map((x) => ({ key: x.id, name: x.name, what: '', choices: { show: 'person' as RecShow, who: x.id, names: false, sound: true } })),
  ];
  return (
    <>
      <section className="gs-rows" data-section="obs-quality">
        <QualityRow<RecordingQuality> name="obs-default" label="Default OBS video quality"
          hint="For links without a preset. Call follows the table’s video quality."
          value={defaultQuality} choices={RECORDING_QUALITIES} disabled={p.readOnly}
          onPick={id => void p.onSave({ ...game, recQuality: id === 'best' ? undefined : id })} />
        {features.liveStreamReconfiguration && p.session && <ActiveRecordings session={p.session} game={game} />}
      </section>
      <section className="gs-front" data-section="record-all">
        <div className="gs-front-main">
          <b>Full table</b>
          <span className="faint small">Video and audio for an OBS Browser Source.</span>
        </div>
        <RecordingActions text={everything} defaultQuality={defaultQuality} fullTable />
      </section>

      <div data-anchor="streams" className="gs-foldbox">
        <button className="gs-fold-btn" data-act="streams" aria-expanded={p.open} onClick={() => p.onOpen(!p.open)}>
          <span className="arrow">{p.open ? '▾' : '▸'}</span>
          <b>Separate streams · {streams.length}</b>
        </button>
        {/* Stays in the page while folded, so the choices below are kept. */}
        <div className="gs-fold-body" hidden={!p.open}>
          <div className="list" data-section="streams">
            {streams.map(st => {
              const url = recordingLink(base(), game, st.choices);
              return (
                <div key={st.key}>
                  {st.key === game.gmId && <div className="set-title">Camera &amp; microphone</div>}
                  <div className="line" data-stream={st.key}>
                    {st.choices.show === 'person' && <Avatar name={st.name} />}
                    <span className="link-title">{st.name}</span>
                    <span className="faint small grow">{st.what}</span>
                    <RecordingActions text={url} defaultQuality={defaultQuality} />
                  </div>
                </div>
              );
            })}
          </div>
          <div data-section="recording" className="gs-builder">
            <div className="faint small">Custom OBS source</div>
            <div className="rowbox">
              <label className="inline small">Shows
                <select data-rec-show value={rec.show} onChange={(e) => setRec({ ...rec, show: e.target.value as RecShow })}>
                  {SHOW.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
              </label>
              {rec.show === 'person' && (
                <label className="inline small">Who
                  <select data-rec-who value={who} onChange={(e) => setRec({ ...rec, who: e.target.value })}>
                    {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
              )}
              <label className="inline small">
                <input type="checkbox" data-rec-names checked={choices.names} disabled={audioOnly} onChange={(e) => setRec({ ...rec, names: e.target.checked })} />
                Names on tiles
              </label>
              <label className="inline small">
                <input type="checkbox" data-rec-sound checked={choices.sound} disabled={audioOnly} onChange={(e) => setRec({ ...rec, sound: e.target.checked })} />
                {rec.show === 'person' ? 'Voice' : rec.show === 'music' ? 'Music' : 'Full mix (voices, music and shared audio)'}
              </label>
              <RecordingActions text={link} defaultQuality={defaultQuality} />
            </div>
          </div>
          <div className="faint small">Use one full mix or combine individual voices with Music only. Mixing both duplicates audio. Existing links keep their original sound settings.</div>
          <div className="faint small">In OBS: Sources → + → Browser, paste the link, set the size you record in (for example 1920 × 1080), and tick “Control audio via OBS” to mix its sound.</div>
        </div>
      </div>
      <div className="set-title">Kept on disk</div>
    </>
  );
}

/**
 * "Save full game log" (N3, GM item 69): checked by default. Off means nothing of the
 * session reaches the folder, so the box must say what that costs: the GM's page then
 * cannot bring the chat back after a reload.
 */
function GameLog(p: { game: Game; readOnly: boolean; session: Session | null; onSave: SaveGame }) {
  const on = savesLog(p.game);
  const running = p.session?.isGm && p.session.startedAt !== null && !p.session.checking ? p.session.saveLog : undefined;
  return (
    <section className="gs-check" data-section="game-log" data-anchor="game-log">
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-save-log
          checked={on}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, saveLog: e.target.checked ? undefined : false })}
        />
        <span>
          Save full game log
          <span className="faint">
            {on
              ? ' · The GM and permanent players can save session events, speech timing, rolls and direct messages. The GM also saves chat attachments.'
              : ' · Reloading clears chat and attachments. Earlier blind rolls can no longer be revealed.'}
          </span>
          {running !== undefined && (
            <>
              <br />
              <span data-game-log-note>
                {running === on
                  ? 'Changes apply next session.'
                  : <b>{running ? 'This session is still being saved' : 'This session is not being saved'}. Changes apply next session.</b>}
              </span>
            </>
          )}
        </span>
      </label>
      <label className="inline small">
        <input type="checkbox" checked={!!p.game.logSpectators} disabled={p.readOnly || !on || running !== undefined}
          onChange={e => void p.onSave({ ...p.game, logSpectators: e.target.checked ? true : undefined })} />
        Save spectator conversations in the GM log
      </label>
    </section>
  );
}

/**
 * "Show direct messages in my chat" (N9, left open in M3): on for new games. When on, everyone's
 * chat says so, because private must not silently stop being private. Only messages sent
 * while it is on are shown, so switching it on does not open up older ones.
 */
function PrivateMessages(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  return (
    <section className="gs-check" data-section="private">
      <label className="inline small grow">
        <input
          type="checkbox"
          data-game-show-private
          checked={!!p.game.showPrivate}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, showPrivate: e.target.checked || undefined })}
        />
        <span>
          Show direct messages in my chat
          <span className="faint"> · Players are notified. Only new messages appear.</span>
        </span>
      </label>
    </section>
  );
}

const QUALITY_WHAT: Record<Quality, string> = {
  auto: 'Adapts to the number of people in the call.',
  low: 'Limits cameras to 15 fps to save bandwidth.',
  balanced: 'Balances detail and bandwidth.',
  high: 'Sharper video uses more upload bandwidth.',
};

const AUDIO_WHAT: Record<AudioQuality, string> = {
  auto: 'Browsers adjust mic and screen audio.',
  voice: `Mic and screen audio up to ${AUDIO_KBPS.voice} kbps.`,
  high: `Mic and screen audio up to ${AUDIO_KBPS.high} kbps.`,
};

const PRIORITY_WHAT: Record<Priority, string> = {
  proportional: 'On a device that set an upload budget, reduce call and OBS video proportionally.',
  call: 'On a device that set an upload budget, keep call video clearer.',
  recording: 'On a device that set an upload budget, keep OBS video clearer.',
};

/** The most people at the table with which Auto still sends a big tile at full size (from the rule itself, never typed). */
const autoFullUpTo = () => {
  let n = 1;
  while (n < 50 && bigTileFull('auto', n)) n++;
  return n; // n - 1 viewers + the sender
};

/**
 * What a camera shown big gets with each choice (GM, 2026-12-18: "I still get low qual image
 * in the big screen"; measured 2026-12-19, DEV-PLAN). Said plainly, so nobody has to guess.
 */
function bigWhat(q: Quality): string {
  const big = 'Large tiles (Speaker view, one other person or over ' + BIG_TILE_PX + ' px)';
  const limit = q === 'high' ? 'can use full camera resolution.'
    : q === 'auto' ? 'can use full camera resolution with up to ' + autoFullUpTo() + ' people.'
    : 'use the same resolution as small tiles.';
  return big + ' ' + limit + ' Based on Chrome. Firefox may send a smaller picture.';
}

function QualityRow<T extends string>(p: {
  name: string; label: string; hint: React.ReactNode; value: T | undefined; choices: { id: T; label: string }[];
  disabled: boolean; onPick: (id: T) => void;
}) {
  return (
    <div className="set-row quality-row">
      <div className="set-label">{p.label}<div className="small dim" id={p.name + '-hint'}>{p.hint}</div></div>
      <div className="seg" role="radiogroup" aria-label={p.label} aria-describedby={p.name + '-hint'}>
        {p.choices.map(x => (
          <label key={x.id}>
            <input type="radio" name={p.name} value={x.id} checked={p.value === x.id}
              data-rec-quality={p.name === 'obs-default' ? x.id : undefined}
              data-quality-pick={p.name === 'video-quality' ? x.id : undefined}
              disabled={p.disabled} onChange={() => p.onPick(x.id)} />
            <span>{x.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function CallQuality(p: { game: Game; readOnly: boolean; onSave: SaveGame }) {
  const q: Quality = p.game.quality ?? 'auto';
  const audio = audioQuality(p.game.audioQuality);
  const policy = priority(p.game.priority);
  return (
    <section data-section="quality" className="gs-rows">
      <QualityRow<Quality> name="video-quality" label="Video quality" hint={QUALITY_WHAT[q]} value={q}
        choices={QUALITIES} disabled={p.readOnly}
        onPick={id => void p.onSave({ ...p.game, quality: id === 'auto' ? undefined : id })} />
      <QualityRow<AudioQuality> name="audio-quality" label="Audio quality" hint={AUDIO_WHAT[audio]} value={audio}
        choices={[{ id: 'auto', label: 'Auto' }, { id: 'voice', label: 'Voice' }, { id: 'high', label: 'High fidelity' }]}
        disabled={p.readOnly} onPick={id => void p.onSave({ ...p.game, audioQuality: id === 'auto' ? undefined : id })} />
      {features.adaptiveBitrate && <QualityRow<Priority> name="upload-priority" label="Upload priority"
        hint={PRIORITY_WHAT[policy]} value={policy} disabled={p.readOnly}
        choices={PRIORITIES}
        onPick={id => void p.onSave({ ...p.game, priority: id })} />}
      <details className="small dim">
        <summary>How call quality works</summary>
        <p>Changes apply during the call. Audio quality also applies to OBS. Shared music stays on its own stereo stream.</p>
        <p>OBS sources set to Call follow these video limits. Each device can lower them further.</p>
        <p data-quality-big>{bigWhat(q)}</p>
      </details>
    </section>
  );
}

const NO_DEVICES: Devices = { cameras: [], mics: [], speakers: [] };

/**
 * The GM's microphone, camera and sound on the sheet: the same rows as in the settings
 * panel at the table. With the table open the table makes the change (it owns the call);
 * without it the choice is kept in this browser, where the table reads it at the start.
 */
/**
 * This device's saved choices, for the cards that show them while no table is open. An open
 * table saves its own changes, so they are read again when it closes: the card must not show
 * what was chosen before the table opened.
 */
function useSavedPrefs(live: boolean) {
  const state = useState(loadPrefs);
  const [, setPrefs] = state;
  useEffect(() => {
    if (!live) setPrefs(loadPrefs());
  }, [live, setPrefs]);
  return state;
}

function DevicesCard(p: { live: boolean }) {
  const getLive = useLiveDevices();
  const live = p.live ? getLive() : null;
  const [prefs, setPrefs] = useSavedPrefs(!!live);
  const [devices, setDevices] = useState<Devices>(NO_DEVICES);
  const change = (c: Parameters<typeof savePrefs>[0]) => setPrefs(savePrefs(c));
  const refresh = useCallback(() => {
    void listDevices().then(setDevices).catch(() => undefined);
  }, []);
  const isLive = !!live;
  useEffect(() => {
    if (isLive) return;
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
  }, [isLive, refresh]);

  if (live) return <div className="gs-rows"><DeviceSettings {...live} /></div>;
  const cleanup = prefs.cleanup !== false;
  return (
    <div className="gs-rows">
      <DeviceSettings
        key="preflight"
        devices={devices}
        micId={devices.mics.find(d => d.deviceId === prefs.micId)?.deviceId}
        camId={prefs.camId && devices.cameras.some((d) => d.deviceId === prefs.camId) ? prefs.camId : devices.cameras[0]?.deviceId}
        hasMic={devices.mics.length > 0}
        hasCam={devices.cameras.length > 0}
        onDevice={(kind, deviceId) => change(kind === 'mic' ? { micId: deviceId } : { camId: deviceId })}
        micOn={false}
        onMicOpened={refresh}
        cleanup={cleanup}
        onCleanup={(on) => change({ cleanup: on })}
        gate={prefs.gate}
        onGate={(level) => change({ gate: level })}
        speakerId={prefs.speakerId}
        onSpeaker={(deviceId) => change({ speakerId: deviceId })}
        soundNote="Used the next time you join the table."
      />
    </div>
  );
}

/** A tint that changes almost nothing: the base's own background. Used until the GM picks one. */
const plainTint = (b: 'dark' | 'light') => BASES[b].bg;

/**
 * Layout and appearance. The pickers are the ones of the settings panel at the table.
 * One checkbox, "Same theme for every player", decides whom the theme picker speaks for
 * (GM, 2026-12-17 and 12-18): off, it sets the theme of this computer; on, the same
 * picker sets the theme of the game, which every page at the table then shows and whose
 * switch is greyed out for the players. One picker with a switch beside it, not two
 * pickers: the GM never has to work out which of two themes is in force.
 */
function Look(p: { game: Game; readOnly: boolean; tableOpen: boolean; onSave: SaveGame }) {
  const getLive = useLiveDevices();
  const live = getLive();
  const [prefs, setPrefs] = useSavedPrefs(!!live);
  const own = {
    layout: live?.layout ?? prefs.layout ?? 'auto',
    theme: live?.theme ?? prefs.theme ?? 'system',
    accent: live ? live.accent : prefs.accent,
    scale: live?.scale ?? clampScale(prefs.scale ?? 1),
    font: live ? live.font : fontOf(prefs.font),
    background: live ? live.background : ownBackground(prefs.background, baseFor(prefs.theme ?? 'system')),
  };
  const setOwn = {
    layout: (l: LayoutPref) => (live ? live.onLayout(l) : setPrefs(savePrefs({ layout: l }))),
    theme: (t: ThemePref) => { if (live) live.onTheme(t); else { setPrefs(savePrefs({ theme: t })); applyTheme(); } },
    accent: (a: string | undefined) => { if (live) live.onAccent(a); else { setPrefs(savePrefs({ accent: a })); applyTheme(); } },
    scale: (v: number) => { if (live) live.onScale(v); else { setPrefs(savePrefs({ scale: clampScale(v) })); applyTheme(); } },
    font: (f: FontId) => { if (live) live.onFont(f); else { setPrefs(savePrefs({ font: f === 'default' ? undefined : f })); applyTheme(); } },
    background: (v: string | undefined) => {
      if (live) return live.onBackground(v);
      const now = loadPrefs();
      setPrefs(savePrefs({ background: { ...now.background, [baseFor(now.theme ?? 'system')]: v } }));
      applyTheme();
    },
    resetLook: () => { if (live) live.onResetLook(); else { setPrefs(savePrefs({ font: undefined, accent: undefined, background: undefined })); applyTheme(); } },
  };

  const forAll = !!p.game.theme;
  const custom = forAll ? p.game.themeCustom : undefined;
  // A colour picker reports every step of a drag: show each at once, write the game file
  // only once the picking pauses.
  const [draft, setDraft] = useState(custom);
  // Review of N5/N7: the save works on the latest game (not the one of the render that
  // started the drag, which would undo other saves made in between); a pick still waiting
  // when Game settings closes is saved then, not dropped; and the draft is not reset from
  // the game while a pick waits or a save is on its way (a save landing mid-drag would make
  // the picker jump back).
  const gameRef = useRef(p.game);
  gameRef.current = p.game;
  const saveRef = useRef(p.onSave);
  saveRef.current = p.onSave;
  const draftRef = useRef(draft);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(0);
  /** Goes up when a save is done, so the draft is brought in line with the game again. */
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (timer.current || inFlight.current > 0) return;
    draftRef.current = custom;
    setDraft(custom);
  }, [custom?.accent, custom?.tint, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    timer.current = null;
    const g = gameRef.current;
    const d = draftRef.current;
    // The theme for everyone was switched off meanwhile: nothing to save.
    if (!d || !g.theme) return;
    if (g.themeCustom && d.accent === g.themeCustom.accent && d.tint === g.themeCustom.tint) return;
    inFlight.current++;
    void saveRef.current({ ...g, themeCustom: d }).finally(() => {
      inFlight.current--;
      setSettled((n) => n + 1);
    });
  };
  const change = (d: { accent: string; tint: string }) => {
    draftRef.current = d;
    setDraft(d);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(send, 400);
  };
  // Closing Game settings (or opening another game) saves a pick that is still waiting.
  useEffect(() => () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    send();
  }, []);
  /** A pick still waiting goes along with the next whole save, so neither undoes the other. */
  const waiting = () => {
    if (!timer.current) return gameRef.current.themeCustom;
    clearTimeout(timer.current);
    timer.current = null;
    return draftRef.current;
  };

  // Without an open table this page shows the game's theme itself, so the GM sees what is
  // being chosen (and each step of a colour drag). With a table open, the table does it.
  const shownCustom = forAll ? draft : undefined;
  useEffect(() => {
    if (p.tableOpen) return;
    enforceTheme(p.game.theme, shownCustom);
    return () => enforceTheme(undefined);
  }, [p.tableOpen, p.game.theme, shownCustom?.accent, shownCustom?.tint]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseNow = (): 'dark' | 'light' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  /** Back to the plain theme for everyone: no colours of the game's own. */
  const clearGame = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    draftRef.current = undefined;
    setDraft(undefined);
    void p.onSave({ ...gameRef.current, themeCustom: undefined });
  };
  const setForAll = (on: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    draftRef.current = undefined;
    setDraft(undefined);
    // Ticked: everyone gets what this screen shows now, the GM's own accent and background
    // included, so nothing jumps for the GM (2026-12-19).
    const base = baseNow();
    // An own colour equal to the theme's own counts as none, so the game is not "custom" for nothing.
    const accent = on && own.accent && own.accent !== BASES[base].accent ? own.accent : undefined;
    const tint = !on ? undefined : tintOf(base, own.background);
    const themeCustom = accent || tint ? { accent: accent ?? BASES[base].accent, tint: tint ?? plainTint(base) } : undefined;
    void p.onSave({ ...gameRef.current, theme: on ? base : undefined, themeCustom });
  };
  const gameBase = p.game.theme ?? 'dark';
  const pickTheme = (t: ThemePref) => {
    if (!forAll) return setOwn.theme(t);
    if (t === 'system' || t === gameBase) return;
    // The game's colours follow to the other base: the theme's own stays the theme's own,
    // and a ready background becomes the same ready background made for that base.
    const c = waiting();
    let themeCustom = c;
    if (c) {
      const from = gameBase;
      const ready = READY_TINTS[from].find((r) => r.hex === c.tint);
      const accent = c.accent === BASES[from].accent ? BASES[t].accent : c.accent;
      const tint = c.tint === plainTint(from) ? plainTint(t) : ready ? tintOf(t, ready.id)! : c.tint;
      themeCustom = accent === BASES[t].accent && tint === plainTint(t) ? undefined : { accent, tint };
    }
    void p.onSave({ ...gameRef.current, theme: t, themeCustom });
  };
  /** One of the game's two colours changed; both back to the theme's own means no colours of its own. */
  const changeGame = (next: { accent: string; tint: string }) => {
    if (next.accent === BASES[gameBase].accent && next.tint === plainTint(gameBase)) return clearGame();
    change(next);
  };
  const gameAccent = draft?.accent ?? BASES[gameBase].accent;
  const gameTint = draft?.tint ?? plainTint(gameBase);
  const pickAccent = (a: string | undefined) => (forAll ? changeGame({ accent: a ?? BASES[gameBase].accent, tint: gameTint }) : setOwn.accent(a));
  const pickBackground = (v: string | undefined) => (forAll ? changeGame({ accent: gameAccent, tint: tintOf(gameBase, v) ?? plainTint(gameBase) }) : setOwn.background(v));
  const resetLook = () => {
    if (!forAll) return setOwn.resetLook();
    setOwn.font('default');
    clearGame();
  };
  const lookChanged = own.font !== 'default' || (forAll ? !!draft : !!own.accent || !!own.background);

  return (
    <div className="gs-rows" data-set="look" data-section="theme">
      <div className="set-row tall">
        <span className="set-label grow">Layout</span>
        <div className="gs-pick"><LayoutPicker value={own.layout} onChange={setOwn.layout} /></div>
      </div>
      <div className="set-row tall" data-anchor="theme">
        <span className="set-label grow">Theme{forAll && <span className="faint"> · for everyone at this table</span>}</span>
        <div className="gs-pick"><ThemePicker value={forAll ? gameBase : own.theme} onChange={pickTheme} locked={forAll && p.readOnly} noSystem={forAll} /></div>
      </div>
      <div className="set-row">
        <span className="set-label grow">Accent colour</span>
        <AccentPicker value={forAll ? (draft && draft.accent !== BASES[gameBase].accent ? draft.accent : undefined) : own.accent} own={forAll ? BASES[gameBase].accent : accentOfTheme(own.theme)} onChange={pickAccent} locked={forAll && p.readOnly} />
      </div>
      <div className="set-row" data-theme-custom-row>
        <span className="set-label grow">Background</span>
        <BackgroundPicker base={forAll ? gameBase : baseFor(own.theme)} value={forAll ? (draft && draft.tint !== plainTint(gameBase) ? draft.tint : undefined) : own.background} onChange={pickBackground} locked={forAll && p.readOnly} />
      </div>
      <div className="set-row tall">
        <span className="set-label grow">Font</span>
        <div className="gs-pick"><FontPicker value={own.font} onChange={setOwn.font} /></div>
      </div>
      <ScaleRow scale={own.scale} onScale={setOwn.scale} />
      {lookChanged && <div className="row end">
        <ResetLook onReset={resetLook} note={forAll ? "Reset your font and the game's colours" : undefined} />
      </div>}
      <div className="set-title">For everyone</div>
      <label className="set-row check">
        <input type="checkbox" data-game-theme-all checked={forAll} disabled={p.readOnly} onChange={(e) => setForAll(e.target.checked)} />
        <span className="grow">
          Use my theme for everyone
          <br />
          <span className="faint small">Locks the theme and colours. Players can still choose their own font and size.</span>
        </span>
      </label>
      <label className="set-row check" data-section="trying">
        <input
          type="checkbox"
          data-game-big-avatars
          checked={!!p.game.bigAvatars}
          disabled={p.readOnly}
          onChange={(e) => void p.onSave({ ...p.game, bigAvatars: e.target.checked || undefined })}
        />
        <span className="grow">Large avatars when cameras are off</span>
      </label>
    </div>
  );
}

/**
 * Rename, reset all links, remove: three buttons as on the board, each asking first.
 * A game is not renamed or removed while its table is open: the links in use carry the name.
 */
function WholeGame(p: { game: Game; store: Store; readOnly: boolean; live: boolean; onSave: SaveGame; onReset: () => Promise<boolean>; onRemove: () => void }) {
  const [mode, setMode] = useState<'rename' | 'reset' | 'move' | null>(null);
  const [name, setName] = useState(p.game.name);
  const [done, setDone] = useState(false);
  if (p.readOnly) return <div className="faint small">This game is read-only here.</div>;
  return (
    <>
      <div className="gs-actions">
        <button data-act="rename-game" disabled={p.live} title={p.live ? 'Leave the table first' : undefined} onClick={() => { setName(p.game.name); setMode(mode === 'rename' ? null : 'rename'); }}>Rename game…</button>
        <button data-act="move-game" aria-expanded={mode === 'move'} onClick={() => setMode(mode === 'move' ? null : 'move')}>Move campaign to another computer…</button>
        <button className="danger-btn" data-act="reset-links" onClick={() => { setMode('reset'); setDone(false); }}>Reset all links…</button>
        <button className="danger-btn" data-act="remove-game" disabled={p.live} title={p.live ? 'Leave the table first' : undefined} onClick={p.onRemove}>Remove game…</button>
      </div>
      {mode === 'rename' && (
        <form className="gs-ask" data-section="rename" onSubmit={(e) => { e.preventDefault(); const v = name.trim(); if (v && v !== p.game.name) void p.onSave({ ...p.game, name: v }); setMode(null); }}>
          <input className="grow" autoFocus data-game-name value={name} maxLength={60} aria-label="Name of the game" onChange={(e) => setName(e.target.value)} />
          <button type="button" onClick={() => setMode(null)}>Cancel</button>
          <button className="primary small-btn" disabled={!name.trim()}>Rename</button>
          <span className="faint small">The links you have sent keep working.</span>
        </form>
      )}
      {mode === 'reset' && (
        <Ask act="reset-links" section="reset" yes="Reset all links" onNo={() => setMode(null)}
          onYes={async () => { const saved = await p.onReset(); setMode(null); setDone(saved); }}>
          All links change. People with old links may still meet in the previous room.
          {p.live && <b> This closes your table and ends any active session.</b>} You then send the new links.
        </Ask>
      )}
      {mode === 'move' && <MoveGame game={p.game} store={p.store} />}
      {done && <div className="small set-enforced">Done. Every link is new: copy them again and send them out.</div>}
    </>
  );
}

/**
 * How to take a game to another machine (GM, 2026-12-26). The app moves nothing by itself:
 * the game is plain files, and the keys behind every link are in game.json.
 */
function MoveGame({ game, store }: { game: Game; store: Store }) {
  const [failed, setFailed] = useState('');
  const folder = `games/${game.id}/`;
  const save = async () => {
    setFailed('');
    try {
      download(await store.gameFile(game.id), 'game.json');
    } catch (e) {
      setFailed(`Could not read the game file: ${(e as Error)?.message || String(e)}`);
    }
  };
  return (
    <div className="gs-move" data-section="move">
      <div>
        <b>Copy the whole campaign</b>
        <p>Keep this folder private. It contains GM access, invitations, files, player backups, the board and logs.</p>
        <ol>
          <li>Leave the table and close the campaign.</li>
          <li>In <span className="mono">{store.folderName}/</span>, copy this folder to the other computer’s workspace under <span className="mono">games/</span>. Create that folder if needed.
            <div className="gs-path"><code>{folder}</code><CopyButton text={folder} path />
              {'showOpenFilePicker' in window && <button className="set-step" data-act="browse-campaign"
                onClick={() => { setFailed(''); void store.showFolder(game.id).catch(() => setFailed('Could not open the campaign folder. Check access.')); }}>
                Browse folder…
              </button>}
            </div>
          </li>
          <li>Reload the app there and open this game. Existing links keep working.</li>
        </ol>
        <p className="small dim">Use one working copy. These folders won’t sync. Pending sends stay in this browser.</p>
      </div>
      <details>
        <summary>Advanced · Transfer GM access only</summary>
        <p>Anyone with <code>game.json</code> can host as GM. It carries links, people and settings.
          Files, player backups, the board and logs stay behind.</p>
        <p>On the other computer choose <b>+ New game</b> → <b>Advanced · Transfer GM access only</b> → <b>Import game.json…</b> and select the saved file.
          Switching an active session uses that computer’s campaign folder.</p>
        <div className="gs-actions"><button data-act="save-game-file" onClick={() => void save()}>Save game.json</button></div>
      </details>
      {failed && <p role="alert" className="warn-text">{failed}</p>}
    </div>
  );
}
