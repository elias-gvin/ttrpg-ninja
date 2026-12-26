// The GM's side: choose the storage folder, manage games, open the table.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { RELEASE_MS } from '../rtc/seatSwitch';
import { chatFromLog, logName } from '../state/chat';
import { GM_FILES } from '../state/files';
import { gameFromFile, gmLink, linksChanged, resetLinks, type Game } from '../state/game';
import { keep, recall } from '../state/prefs';
import type { GmSide, GmResume, Session } from '../state/session';
import { folderAccessSupported, Store, type OpenResult } from '../state/store';
import type { StorageChange } from '../state/storageCopy';
import { readArchive, type RecordLine } from '../state/archive';
import { GameSettings } from './GameSettings';
import { StorageDialog } from './StorageDialog';
import { JoinScreen, type JoinResult } from './JoinScreen';
import type { DraftRecovery } from './Chat';
import { Table, UnsentWork } from './Table';
import { claim, forgetLive, handedOver, readLive, takeOver, writeLive, ALIVE_EVERY_MS, LIVE_KEY, type Hold, type LiveRecord } from './gmLive';

/** Test aids in the address: #gm&store=test (a private in-browser folder), fake=1. */
function flags() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  return { testStore: p.get('store') === 'test', fake: p.get('fake') === '1' };
}

type Live = { gameId: string; joined: JoinResult | null; resume: GmResume; legacyLog?: boolean; archive?: RecordLine[]; music?: 'device' | 'tab'; sharing?: boolean };

// A reload of the GM's page must not end the game (GM, 2026-12-17), and since 2026-12-19
// neither does closing it: the running session is remembered in the browser (gmLive.ts),
// held by one tab at a time, and gone back into when the app is opened again.

export function GmApp() {
  const f = useRef(flags()).current;
  const [opened, setOpened] = useState<OpenResult | null>(null);
  const [change, setChange] = useState<StorageChange<Store>>();
  const [error, setError] = useState<string>();
  const [games, setGames] = useState<Game[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(() => recall('table.gm.game'));
  const jumpToFiles = useRef(false);
  const [view, setView] = useState<'settings' | 'table'>('settings');
  const [live, setLive] = useState<Live | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  /** The running session is held by another tab of this browser, was just taken over by one, or moved to another device. */
  const [blocked, setBlocked] = useState<'other' | { reason: 'taken' | 'moved'; session: Session | null } | null>(null);
  const gmDraft = useRef<DraftRecovery | null>(null);
  const activeSession = useRef(session);
  activeSession.current = session;
  const hold = useRef<Hold | null>(null);
  const gamesRef = useRef<Game[]>([]);
  const pendingLinks = useRef<Game | null>(null);
  const [issuing, setIssuing] = useState(false);
  gamesRef.current = games;
  // The live table as it is now. A takeover changes its session while the game stays the same.
  const liveRef = useRef(live);
  liveRef.current = live;

  const legacyLog = (at: number | null) => !!liveRef.current?.legacyLog && liveRef.current.resume.startedAt === at;
  const store = opened?.state === 'open' ? opened.store : null;

  const unsavedEvents = useSyncExternalStore(
    useCallback(fn => store?.subscribeLogErrors(fn) ?? (() => undefined), [store]),
    () => store?.unsavedEvents ?? 0,
  );

  useEffect(() => {
    if (!unsavedEvents) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedEvents]);

  useEffect(() => {
    Store.restore(f.testStore).then(setOpened).catch((e: Error) => setError(e.message));
  }, [f.testStore]);

  /** This tab now holds the session; if another tab takes it over, this one leaves the table (without ending it). */
  const adopt = (h: Hold) => {
    hold.current = h;
    void h.lost.then(() => {
      if (hold.current !== h) return;
      hold.current = null;
      setLive(null);
      setSession(null);
      setView('settings');
      setBlocked({ reason: 'taken', session: activeSession.current });
    });
  };

  /** Go back into a remembered session, as after a reload. */
  const resume = async (s: Store, was: LiveRecord, view: 'settings' | 'table', moved = false) => {
    const owner = hold.current;
    // No table on a game this app cannot save: see openTable.
    if (s.frozen(was.gameId)) return;
    // The chat so far comes back from the session's log. A session without a log
    // (N3) starts again with an empty chat on this page: there is nothing to read.
    const saveLog = was.saveLog !== false;
    const text = saveLog && was.startedAt !== null ? await s.readLog(was.gameId, logName(was.startedAt, !was.preciseLog)) : '';
    // The accepted offer is already durable. Delay only the new publication.
    if (moved) await new Promise(resolve => setTimeout(resolve, RELEASE_MS));
    if (!owner || hold.current !== owner) return;
    const history = chatFromLog(text);
    // A board that was shown stays shown (N10); a screen share cannot, the browser asks first.
    // Music from an input starts again by itself; a share and music from a tab cannot, the GM is told (2026-12-19).
    const base = { gameId: was.gameId, joined: null };
    setLive(was.startedAt === null ? { ...base, resume: { closed: was.closed } } : {
      ...base, archive: readArchive(text), legacyLog: !was.preciseLog, music: was.music, sharing: was.sharing === true,
      resume: { closed: was.closed, startedAt: was.startedAt, lastSeen: was.aliveAt ?? was.startedAt, history, saveLog,
        board: was.board === 'hidden' ? 'hidden' : was.board === true },
    });
    setCurrentId(was.gameId);
    setView(view);
  };

  useEffect(() => {
    if (!store) return;
    setLoaded(false);
    store.listGames().then(async (list) => {
      setGames(list);
      const target = readLive();
      if (target && list.some(g => g.id === target.gameId)) {
        const h = hold.current ?? await claim();
        const was = readLive(); // The previous owner may have left while claim waited.
        if (!was || was.gameId !== target.gameId || store.frozen(was.gameId)) {
          if (h && h !== hold.current) h.release();
        } else if (h) {
          if (!hold.current) adopt(h);
          await resume(store, was, was.view === 'table' ? 'table' : 'settings');
        } else setBlocked('other');
      }
      setLoaded(true);
    }).catch((e: Error) => setError(e.message));
  }, [store]);

  // The other tab left the table and released its hold.
  useEffect(() => {
    if (blocked !== 'other') return;
    const onStorage = (e: StorageEvent) => { if (e.key === LIVE_KEY && e.newValue === null) setBlocked(null); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [blocked]);

  useEffect(() => {
    if (currentId) keep('table.gm.game', currentId);
  }, [currentId]);

  const current = games.find((g) => g.id === currentId) ?? games[0] ?? null;

  const save = async (game: Game) => {
    if (!store) return false;
    const previous = gamesRef.current.find(g => g.id === game.id);
    // Keep working invitations visible until the replacement proofs are on disk.
    const issuingLinks = !previous || previous.password !== game.password || previous.room !== game.room
      || linksChanged(previous, game) || previous.players.length !== game.players.length
      || game.players.some((p, i) => previous.players[i].id !== p.id || previous.players[i].key !== p.key);
    if (issuingLinks) {
      pendingLinks.current = game;
      setIssuing(true);
    } else {
      setGames(list => list.map(g => g.id === game.id ? game : g));
    }
    try {
      const saved = await store.saveGame(game);
      if (!previous) setGames(list => [...list, saved]);
      else if (issuingLinks) setGames(list => list.map(g => g.id === game.id ? saved : g));
      else setGames(list => list.map(g => g === game ? saved : g));
      return true;
    } catch (e) {
      const reason = (e as Error).message;
      setError(issuingLinks ? `Could not save invitations. No new links were issued. ${reason}`
        : `Changes are only in this tab. Could not save to the storage folder: ${reason}`);
      return false;
    } finally {
      if (pendingLinks.current === game) {
        pendingLinks.current = null;
        setIssuing(false);
      }
    }
  };

  // What the running session needs from this page. It reads the game through a ref, so
  // changes made in Game settings while the table is open take effect at once.
  const gmSide = useMemo<GmSide>(() => ({
    game: () => gamesRef.current.find((g) => g.id === live?.gameId)!,
    seen: (playerId, name, logged) => {
      // A player can arrive while a different invitation is being saved.
      const game = pendingLinks.current?.id === live?.gameId ? pendingLinks.current : gamesRef.current.find(g => g.id === live?.gameId);
      if (!game) return;
      // With the log off (N3) the time of a visit is not kept either; the name still is,
      // because the player list is where names live.
      if (!logged && game.players.find((p) => p.id === playerId)?.name === name) return;
      void save({
        ...game,
        players: game.players.map((p) => (p.id === playerId ? { ...p, name, ...(logged ? { lastSeen: new Date().toISOString() } : {}) } : p)),
      });
    },
    get archive() { return liveRef.current?.archive; },
    // The table moves between browsers or machines (G27): the device that takes over carries on
    // with the session this one was running, on a fresh connection, as after a reload.
    preciseLog: at => !legacyLog(at),
    takeOver: (state) => {
      if (!store || !hold.current || store.frozen(state.gameId)) return false;
      const was = handedOver(state, Date.now());
      // Remembered at once: a reload before the table is back carries on with the same session.
      writeLive(was);
      setSession(null);
      void resume(store, was, 'table', true);
      return true;
    },
    log: (startedAt, _event, line) => {
      const now = liveRef.current;
      if (now && store) store.log(now.gameId, logName(startedAt, legacyLog(startedAt)), line);
    },
    saveMedia: async (file, blob) => {
      // Throws when nothing was written: the session then keeps the bytes in memory
      // instead of counting on reading them back from the folder.
      if (!live || !store) throw new Error('not saved');
      await store.saveMedia(live.gameId, file, blob);
    },
    loadMedia: async (file) => (live && store ? store.loadMedia(live.gameId, file) : null),
    // The board (N10) is saved whatever the log switch says: it is game content, not the session log.
    saveBoard: async (text) => {
      if (!live || !store) throw new Error('not saved');
      await store.saveBoard(live.gameId, text);
    },
    loadBoard: async () => (live && store ? store.loadBoard(live.gameId) : null),
    setAsideBoard: async (text, reason) => {
      if (!live || !store) throw new Error('no folder');
      return store.setAsideBoard(live.gameId, text, reason);
    },
    // Everyone's files and notes (N11), in games/<id>/files/<person>/.
    ...(live && store ? {
      files: store.filesOf(live.gameId), backups: store.backupsOf(live.gameId),
      pickBoard: 'showOpenFilePicker' in window ? async () => (await store.showFolder(live.gameId, GM_FILES, 'board'))[0] : undefined,
    } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [live?.gameId, store]);

  // What is shown and played, so opening this page again can bring it back or say it stopped (N10, 2026-12-19).
  const showing = useShowing(session);

  useLayoutEffect(() => {
    if (!live || !session || session.checking || session.phase !== 'in' || !hold.current) return;
    const record: LiveRecord = {
      ...session.handover, view,
      ...(session.musicOn && session.musicSource ? { music: session.musicSource } : {}),
      ...(session.screenOn ? { sharing: true } : {}),
    };
    // After a reveal the file on disk may still contain the previous private scene.
    let active = true;
    const remember = () => {
      if (active && hold.current) writeLive({ ...record, board: session.boardHidden ||
        (session.boardLive && session.boardSaves.dirty) ? 'hidden' : session.boardOn });
    };
    remember();
    if (session.boardLive && session.boardSaves.dirty) void session.boardSaves.flush().then(remember);
    // A sign of life now and then, so a session left long ago is not picked up again (gmLive.STALE_MS).
    const t = setInterval(remember, ALIVE_EVERY_MS);
    return () => { active = false; clearInterval(t); };
  }, [live, session, view, showing]);

  // Game settings changed while the table is open: let the session re-check everyone.
  useEffect(() => {
    session?.recheck();
  }, [games, session]);

  // The GM's name or picture changed while the table is open: show it to everyone now.
  const liveNow = live ? games.find((g) => g.id === live.gameId) : undefined;
  const liveName = liveNow?.gmName;
  const liveAvatar = liveNow?.gmAvatar;
  useEffect(() => {
    if (session && liveName) session.setProfile(liveName, liveAvatar);
  }, [session, liveName, liveAvatar]);

  if (error && (!store || !loaded)) return <Gate title="Something went wrong" text={error} />;
  if (!opened || (store && !loaded)) return <Gate title="Loading…" />;

  if (opened.state !== 'open') {
    if (!folderAccessSupported) {
      return (
        <Gate
          title="The GM side needs Chromium, Chrome or Edge"
          text="Games and settings are saved as files in a folder on your computer, and only those browsers can do that. Players can use any modern browser."
        />
      );
    }
    const pick = (fn: () => Promise<OpenResult>) => {
      setError(undefined);
      fn().then(setOpened).catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    };
    return opened.state === 'locked' ? (
      <Gate
        title="Open your storage folder"
        text={`Your games are in the folder "${opened.name}". The browser asks for a click before it lets this page use it again.`}
        action={`Open "${opened.name}"`}
        onAction={() => pick(opened.unlock)}
        alt="Choose another folder…"
        onAlt={() => pick(async () => ({ state: 'open', store: await Store.choose() }))}
        error={error}
      />
    ) : (
      <Gate
        title="Choose a storage folder"
        text="Choose an empty folder or an existing workspace. Keep it private. It contains invitation keys and room passwords."
        action="Choose folder…"
        onAction={() => pick(async () => ({ state: 'open', store: await Store.choose() }))}
        error={error}
      />
    );
  }

  if (blocked && blocked !== 'other' && blocked.reason === 'moved') {
    return (
      <Gate
        title="The table moved to another device"
        text="This device left the table. Your campaign folder and pending sends stay here."
        recovery={blocked.session && <UnsentWork session={blocked.session} draft={gmDraft.current} />}
        action="Back to Game settings"
        act="moved-ok"
        onAction={() => setBlocked(null)}
      />
    );
  }
  if (blocked) {
    const take = async () => {
      const target = readLive(true);
      if (!target || !games.some(g => g.id === target.gameId) || opened.store.frozen(target.gameId)) {
        setError('Cannot take over here. Check the game folder and finish joining in the other tab. If that tab has closed, reload this page.');
        return;
      }
      const h = await takeOver();
      const was = readLive(true);
      if (!was || was.gameId !== target.gameId || opened.store.frozen(was.gameId)) {
        h.release();
        setError('The table changed during the switch. Check the other tab.');
        return;
      }
      setError(undefined);
      setBlocked(null);
      adopt(h);
      await resume(opened.store, was, 'table');
    };
    return blocked === 'other' ? (
      <Gate
        title="The table is open in another tab"
        text="Only one tab can be the GM. Go back to that tab or take over here. The other tab will leave the table and players will see you again after a moment."
        action="Take over here"
        act="take-over"
        error={error}
        onAction={() => void take()}
      />
    ) : (
      <Gate
        title="The table moved to another tab"
        text="Another tab took over, so this tab left the table."
        recovery={blocked.session && <UnsentWork session={blocked.session} draft={gmDraft.current} />}
        action="Take it back here"
        act="take-back"
        error={error}
        onAction={() => void take()}
      />
    );
  }

  const liveGame = live ? games.find((g) => g.id === live.gameId) ?? null : null;
  // The two-part switch at the table (GM, 2026-12-19 09:15: "I didn't mean remove the toggle").
  // On Game settings it does not come back to the workspace line: there "Go to the table" in the game's row is the way.
  const switcher = (
    <div className="switch" role="tablist">
      <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} data-act="show-table" onClick={() => setView('table')}>Table</button>
      <button role="tab" aria-selected={view === 'settings'} className={view === 'settings' ? 'on' : ''} data-act="open-settings" onClick={() => setView('settings')}>Game settings</button>
    </div>
  );

  const openTable = async (start: boolean) => {
    // A game saved by a newer app is shown, not played: nothing from the table could be saved.
    if (!current || store?.frozen(current.id)) return;
    if (!live) {
      // A session can run in one tab only: Start session in a second tab offers to take that one over instead.
      const h = hold.current ?? await claim(1);
      if (!h) return setBlocked('other');
      if (!hold.current) adopt(h);
      setLive({ gameId: current.id, joined: null, resume: { start } });
    } else if (start) {
      session?.start();
    }
    setView('table');
  };

  const tableClosed = () => {
    forgetLive();
    hold.current?.release();
    hold.current = null;
    setLive(null);
    setSession(null);
    setView('settings');
  };

  return (
    <>
      {unsavedEvents > 0 && (
        <div className="banner bad log-error" role="alert">
          Session log incomplete. {unsavedEvents} unsaved event(s) in this tab. Check folder access and free space before closing.
          {' '}<button className="quiet" onClick={() => void opened.store.flushLogs()}>Retry saving</button>
        </div>
      )}
      {/* The table stays mounted while the GM looks at Game settings, so the call goes on. */}
      {live && liveGame && (
        <div style={{ display: view === 'table' ? 'contents' : 'none' }}>
          {live.joined ? (
            <Table
              visible={view === 'table'}
              link={{ ...gmLink(liveGame, opened.store.gmName), fake: f.fake }}
              id={liveGame.gmId}
              joined={live.joined}
              gm={gmSide}
              topSlot={switcher}
              onFileSettings={() => {
                jumpToFiles.current = true;
                setCurrentId(liveGame.id);
                setView('settings');
              }}
              onSession={setSession}
              resume={live.resume}
              stopped={{ music: live.music, sharing: live.sharing }}
              onProfile={(name, avatar) => void save({ ...liveGame, gmName: name, gmAvatar: avatar })}
              onLeft={tableClosed}
              gmDraft={gmDraft}
              onMoved={() => { tableClosed(); setBlocked({ reason: 'moved', session }); }}
              onConflict={() => setView('table')}
            />
          ) : (
            <div className="with-top">
              <header className="topbar"><span className="game">{liveGame.name}</span><span className="grow" />{switcher}</header>
              <JoinScreen
                key={(liveGame.gmName ?? '') + (liveGame.gmAvatar?.length ?? 0)}
                gm
                fixedAvatar={liveGame.gmAvatar ?? null}
                // Start session goes straight to the table with the devices used last time;
                // the preview stays on screen only if the camera or microphone cannot be opened.
                link={{ ...gmLink(liveGame, opened.store.gmName), fake: f.fake, auto: true }}
                onJoin={(joined) => {
                  if (joined.name !== (liveGame.gmName ?? '')) void save({ ...liveGame, gmName: joined.name });
                  setLive({ ...live, gameId: liveGame.id, joined });
                }}
              />
            </div>
          )}
        </div>
      )}
      {(view === 'settings' || !live) && (
        <GameSettings
          jumpToFiles={jumpToFiles}
          store={opened.store}
          games={games}
          current={current}
          issuing={issuing}
          liveGameId={live?.gameId ?? null}
          session={session}
          error={error}
          onDismissError={() => setError(undefined)}
          onSelect={setCurrentId}
          onSave={save}
          onRemove={async (game) => {
            await opened.store.removeGame(game.id);
            setGames((list) => list.filter((g) => g.id !== game.id));
            setCurrentId(null);
          }}
          onAddGame={async (text, replace) => {
            const { id } = gameFromFile(text);
            if (replace && live?.gameId === id) throw new Error('The table of this game is open here. Leave the table first.');
            const added = await opened.store.addGame(text, replace);
            if (added === 'exists') return added;
            setGames(list => list.some(g => g.id === id) ? list.map(g => g.id === id ? added : g) : [...list, added]);
            setCurrentId(id);
            return added;
          }}
          onChangeFolder={async () => {
            try {
              setChange(await opened.store.changeFolder());
            } catch (e) {
              if (e instanceof Error && e.name === 'AbortError') return;
              setError(`Could not open the folder. ${e instanceof Error ? e.message : String(e)}`);
            }
          }}
          onOpenTable={start => void openTable(start)}
          onLeaveTable={() => session ? void session.close() : tableClosed()}
          onResetLinks={async (game) => {
            if (live?.gameId === game.id) {
              await session?.end();
              await session?.close();
              tableClosed();
            }
            return save(resetLinks(game));
          }}
        />
      )}
      {change && <StorageDialog workspace current={opened.store.folderName} change={change}
        cancel={() => setChange(undefined)} done={next => {
          // A manual switch out of the demo workspace must also survive reload.
          if (f.testStore) {
            const url = new URL(location.href);
            const params = new URLSearchParams(url.hash.slice(1));
            params.delete('store');
            url.hash = params.toString();
            history.replaceState(history.state, '', url);
          }
          setChange(undefined);
          setError(undefined);
          setOpened({ state: 'open', store: next });
          setCurrentId(null);
        }} />}
    </>
  );
}

function Gate(p: {
  title: string;
  text?: string;
  recovery?: React.ReactNode;
  action?: string;
  /** For automated checks: data-act of the action button. */
  act?: string;
  onAction?: () => void;
  alt?: string;
  onAlt?: () => void;
  error?: string;
}) {
  return (
    <div className="center">
      <div className="card narrow">
        <h1>{p.title}</h1>
        {p.text && <p className="dim">{p.text}</p>}
        {p.recovery}
        {p.error && <div className="warn">{p.error}</div>}
        {p.action && <button className="primary" data-act={p.act} onClick={p.onAction}>{p.action}</button>}
        {p.alt && <button className="quiet" onClick={p.onAlt}>{p.alt}</button>}
        <p><a className="small" href="./guide/" target="_blank" rel="noreferrer">Guide</a></p>
      </div>
    </div>
  );
}

/** Track the lifecycle and media needed for restoring this tab. */
function useShowing(session: Session | null): string {
  const subscribe = useCallback((fn: () => void) => session?.subscribe(fn) ?? (() => undefined), [session]);
  return useSyncExternalStore(subscribe, () => (session ? `${session.phase}:${session.checking}:${session.startedAt}:${session.boardHidden ? 'h' : session.boardOn ? 'b' : ''}${session.screenOn ? 's' : ''}${session.musicOn ? session.musicSource ?? '' : ''}` : ''));
}
