// The GM uses the workspace. Each permanent player has a separate local folder.
import { cleanName, errorText, extsFor, allowed, kindOf, limitsLine, MAX_SHARED_BYTES, sameName, typeOf, type FileEntry, type FileError, type FileKind, fileMessage as words } from '../state/files';
import { BackupOptions, LocationChoice, Outbox, SendCopy } from './FileSharing';
import type { NoteVersion } from '../state/noteVersions';
import { prepareFilePicture } from './filePicture';
import { download } from './download';
import { Fragment, useSyncExternalStore, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { sizeText } from '../state/chat';
import type { FileWorkspace } from '../state/fileWorkspace';
import type { Adding } from '../state/addingFiles';
import { caretAfter, TextHistory } from '../state/history';
import type { Session } from '../state/session';
import type { NoteDraft } from '../state/unsaved';
import { MAX_FORMATTED, parseMarkdown, type Block, type Inline } from './markdown';
import { usePanelWidth } from './Panel';

export { AUTOSAVE_MS } from '../state/unsaved';

/** The two sizes of the files (the GM's choice is remembered per device, prefs.filesSize). */
export type FilesSize = 'wide' | 'side';

const ICON: Record<FileKind, string> = { note: '📝', picture: '🖼', pdf: '📄', board: '✏️', music: '🎵' };
/** The list in small groups, so what kind of thing each file is never has to be guessed. */
const GROUPS: { title: string; kinds: FileKind[] }[] = [
  { title: 'Notes', kinds: ['note'] },
  { title: 'Pictures and PDF', kinds: ['picture', 'pdf'] },
  { title: 'Boards', kinds: ['board'] },
  { title: 'Music', kinds: ['music'] },
];

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Opens the browser's file dialog for files of these extensions; [] when the person closes it. */
function chooseFiles(exts: string[]): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = exts.map((e) => '.' + e).join(',');
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

interface FilesProps {
  onSettings?: (target?: 'recovery') => void;
  session: Session;
  size: FilesSize;
  /** Switch between the wide and the side size; absent on a phone, which has the side panel only. */
  onSize?: (s: FilesSize) => void;
  /** Close the files (the wide size has no rail icon beside it to read as "close"). */
  onClose?: () => void;
}

function useWorkspace(session: Session) {
  const [, update] = useState(0);
  useLayoutEffect(() => session.subscribe(() => update(n => n + 1)), [session]);
  return session.files.workspace;
}

export function PlayerFileSettings({ session, expanded }: { session: Session; expanded: boolean }) {
  useWorkspace(session);
  const storage = session.files.personal;
  const [change, setChange] = useState(false);
  const [error, fail] = useState('');
  if (!storage) return null;
  const blocked = session.files.storageBlocked;
  return <details className="file-options storage-options" data-set="files" open={expanded}>
    <summary>Files &amp; Storage</summary>
    <div className="storage-location">
      <div>
        {storage.location}
        {storage.inBrowser && <small>Clearing site data removes your local files from this browser.</small>}
      </div>
      {storage.host && !change && <div className="storage-actions">
        {!storage.inBrowser && 'showOpenFilePicker' in window &&
          <button onClick={() => void storage.browse().catch(() => fail('Could not open this folder. Check access.'))}>Open folder</button>}
        <button data-act="files-change" disabled={!!blocked} onClick={() => setChange(true)}>Change file location…</button>
        <button data-act="files-export" disabled={storage.busy || !!blocked} title="Save all your files and the history of your notes as one .zip file"
          onClick={() => {
            fail('');
            storage.exportAll().then(blob => download(blob, `my-files-${new Date().toISOString().slice(0, 10)}.zip`),
              e => fail((e as Error)?.message || 'Could not export your files.'));
          }}>Export all files</button>
      </div>}
    </div>
    {error && <span role="alert">{error}</span>}
    {(change || !storage.host) && <LocationChoice session={session} storage={storage} done={() => setChange(false)} />}
    {blocked && <small>{blocked}</small>}
    {storage.host && !change && <BackupOptions session={session} />}
  </details>;
}

export function Files(props: FilesProps) {
  const workspace = useWorkspace(props.session);
  return <FilesPanel key={workspace.location} {...props} />;
}

function FilesPanel({ session, size, onSize, onClose, onSettings }: FilesProps) {
  const { workspace, backup } = session.files;
  const { unsaved, uploads, files, more, opened, rejected, historyWarning, lastCopy } = workspace;
  const adding = uploads.rows;
  const arrived = uploads.arrived;
  const { width, handle } = usePanelWidth('files-resize');
  const wide = size === 'wide';
  const isGm = session.isGm;
  const [changing, setChanging] = useState(false);
  const [sharing, setSharing] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [actions, setActions] = useState<string>();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [boarding, setBoarding] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  /** Leaving the open note now would leave text not saved for a reason only the person can settle: what to do if they leave anyway. */
  const [asking, setAsking] = useState<{ why: FileError; name: string; then: () => void } | null>(null);
  const reachable = session.files.reachable;
  const storageBlocked = session.files.storageBlocked || (opened ? 'Close the file to change storage.' : busy ? 'Finish saving files to change storage.' : '');
  /** What was last typed in a rename box, shown again after a clash. */
  const renameTyped = useRef<string | null>(null);

  useEffect(() => {
    if (reachable && !session.files.personal?.busy) void workspace.refresh();
  }, [workspace, reachable, session.files.personal?.busy, workspace.incoming, workspace.pictures]);

  /** Leave the open note (to close it or open another), asking first when its text would stay unsaved. */
  const leave = (then: () => void) => {
    const why = opened && unsaved.notes.get(opened.name)?.conflict;
    if (why && opened) setAsking({ why, name: opened.name, then });
    else then();
  };
  const open = (f: FileEntry) => {
    if (opened?.name === f.name) return;
    leave(() => workspace.open(f));
  };

  const run = async (job: () => Promise<unknown>, name?: string) => {
    setBusy(true);
    setNote(undefined);
    try {
      await job();
      await workspace.refresh();
      return true;
    } catch (e) {
      setNote(words(e, name));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createNote = async (typed: string) => {
    const stem = typed.trim().replace(/\.md$/i, '') || 'Note';
    const name = cleanName(`${stem}.md`);
    if (kindOf(name) !== 'note') return setNote(errorText('name'));
    const taken = files?.find(f => sameName(f.name, name))?.name;
    // The name box stays open with the name in it, to change it.
    if (taken) return setNote(errorText('exists', taken));
    let entry: FileEntry | undefined;
    if (await run(async () => { entry = await workspace.fileWrite(name, new Blob([], { type: 'text/plain' })); }, name) && entry) {
      setNaming(null);
      open(entry);
    }
  };

  const add = (list: File[]) => workspace.add(list, prepareFilePicture);

  const rename = async (from: string, typed: string) => {
    const ext = /\.([^.]+)$/.exec(from)![1];
    const stem = typed.trim().replace(new RegExp(`\\.${ext}$`, 'i'), '');
    const to = cleanName(`${stem}.${ext}`);
    setRenaming(null);
    renameTyped.current = typed;
    if (!stem || to === from) return;
    // A clash keeps the rename box open with what was typed, to choose another name.
    if (!(await run(() => workspace.fileRename(from, to), to))) setRenaming(from);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropping(false);
    if (!reachable || changing) return;
    void add([...e.dataTransfer.files]);
  };

  const limits = limitsLine(isGm);
  const limitsTitle = `${limits}. Larger pictures shrink to fit. GIFs keep their original size.`;
  const going = (a: Adding) => (a.failed
    ? <span className="files-sub bad-text">⚠ Not added: {a.failed}</span>
    : <span className="files-sub">Saving on this device…</span>);

  const hasRecipients = session.copyRecipients().length > 0;
  const row = (f: FileEntry) => {
    const kind = kindOf(f.name)!;
    if (renaming === f.name) {
      return (
        <form key={f.name} className="files-name" onSubmit={(e) => { e.preventDefault(); void rename(f.name, (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value); }}>
          <input autoFocus name="n" data-files-rename defaultValue={renameTyped.current ?? f.name.replace(/\.[^.]+$/, '')} maxLength={90} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
          <span className="dim small">.{/\.([^.]+)$/.exec(f.name)![1]}</span>
          <button className="primary" data-act="file-rename-ok">Rename</button>
        </form>
      );
    }
    const kept = unsaved.notes.has(f.name);
    const bad = unsaved.notes.get(f.name)?.failed;
    const boardLocked = kind === 'board' && session.startedAt === null;
    const sub = boardLocked ? 'Start a session to show the board' : kind === 'board' ? (isGm ? 'open on the board' : sizeText(f.bytes)) : kind === 'music' ? 'plays in your own player' : sizeText(f.bytes);
    return (
      <Fragment key={f.name}>
        <div className={'files-row' + (opened?.name === f.name ? ' on' : '') + (bad ? ' bad' : '')} data-file={f.name} data-kind={kind}>
          <button
            className="files-open"
            data-act="file-open"
            disabled={boardLocked}
            title={boardLocked ? sub : kind === 'board' ? 'Open on the board' : kind === 'music' ? 'Music' : 'Open'}
            onClick={() => {
              if (kind === 'board') setBoarding(boarding === f.name ? null : f.name);
              else open(f);
            }}
          >
            <span className="files-icon">{ICON[kind]}</span>
            <span className="files-what">
              <span className="files-fname">{f.name}</span>
              <span className="files-sub">
                {sub}
                {!kept && backup?.isBackedUp(f) &&
                  <span className="files-backed" role="img" title="This version is backed up to the GM" aria-label="This version is backed up to the GM">
                    ✓ GM
                  </span>}
                {arrived.has(f.name) && <span className="files-arrived" data-file-arrived> · ✓ {isGm ? "in the game's folder" : "saved on this device"}</span>}
              </span>
            </span>
            {bad
              ? <span className="files-mark bad" data-file-unsaved="failed" title="Saving this note failed. Your text is kept on this page and is sent by itself.">⚠ Not saved</span>
              : kept && <span className="files-mark" data-file-unsaved="sending" title="Your last changes are kept on this page and are being saved">Saving…</span>}
            {workspace.isNew(f.name) && <span className="files-mark new" data-file-new title="Recently added">New</span>}
          </button>
          {reachable && (
            <>
              {allowed(f.name, false) && f.bytes <= MAX_SHARED_BYTES && hasRecipients && (
                <button className="files-act" data-act="file-send-copy" disabled={kept || opened?.name === f.name}
                  title={kept || opened?.name === f.name ? 'Save and close this file before sending' : 'Send a copy'}
                  aria-label={`Send a copy of ${f.name}`} onClick={() => setSharing(sharing === f.name ? undefined : f.name)}>Send a copy</button>
              )}
              <button className="files-act" data-act="file-more" disabled={kept || opened?.name === f.name}
                title={kept || opened?.name === f.name ? 'Save and close this file before renaming or removing it' : undefined}
                aria-label={"More actions for " + f.name}
                aria-expanded={actions === f.name} onClick={() => {
                  setActions(actions === f.name ? undefined : f.name);
                  setDeleting(null);
                }}>⋮</button>
              {actions === f.name && opened?.name !== f.name && !kept && (
                <div className="file-actions">
                  <button className="quiet" data-act="file-rename" onClick={() => {
                    setActions(undefined);
                    renameTyped.current = null;
                    setRenaming(f.name);
                  }}>Rename</button>
                  <button className="quiet bad" data-act="file-delete" onClick={() => {
                    setActions(undefined);
                    setDeleting(f.name);
                  }}>Delete…</button>
                </div>
              )}
            </>
          )}
        </div>
        {sharing === f.name && opened?.name !== f.name && !kept && <SendCopy session={session} name={f.name} close={() => setSharing(undefined)} />}
        {deleting === f.name && opened?.name !== f.name && !kept && (
          <div className="file-options files-confirm" data-files-confirm="delete">
            <strong>Delete “{f.name}”?</strong>
            <div className="small dim">Other devices keep their copies.</div>
            {backup?.canUpload && <div className="small dim">The GM’s backup may remain recoverable for up to 30 days.</div>}
            <div className="row end">
              <button className="quiet" onClick={() => setDeleting(null)}>Cancel</button>
              <button className="danger-btn" data-act="file-delete-ok" onClick={() => { setDeleting(null); void run(() => workspace.fileDelete(f.name), f.name); }}>Delete file</button>
            </div>
          </div>
        )}
        {!boardLocked && boarding === f.name && (
          <div className="files-confirm" data-files-confirm="board">
            Open “{f.name}” on the board? This replaces the working scene and keeps the original file.{' '}
            {session.boardLive ? 'Everyone will see the new scene.' : 'It opens privately until you choose Show to players.'}{' '}
            <button className="quiet" data-act="file-board-ok" onClick={() => { setBoarding(null); void run(() => session.openOnBoard(f.name), f.name); }}>Open on the board</button>{' '}
            <button className="quiet" onClick={() => setBoarding(null)}>Cancel</button>
          </div>
        )}
      </Fragment>
    );
  };


  /** The list: who owns it, what can be done with it, then the files in groups. In the side size it gives way to an open file. */
  const listPart = (wide || !opened) && (
    <div className="files-col">
      {session.files.personal && (
        <div className="files-own small dim" data-files-own>
          <span className="grow">{session.files.personal.location}</span>
          {backup && onSettings && <button className="quiet" data-act="recover-files" disabled={!!storageBlocked}
            title={storageBlocked || 'Choose files to restore from the GM'} onClick={() => onSettings('recovery')}>
            Restore from GM backup ›
          </button>}
        </div>
      )}
      <div className="files-tools">
        <button className="quiet" data-act="file-new-note" disabled={!reachable || busy} title="Make a new note (a character sheet is a note too)" onClick={() => setNaming(naming === null ? '' : null)}>＋ New note</button>
        <button className="quiet" data-act="file-add" disabled={!reachable || busy} title={(isGm ? 'Add notes, pictures, PDFs, boards or music from this computer. ' : 'Add pictures, PDFs or .md notes from this computer. ') + limitsTitle} onClick={() => void chooseFiles(extsFor(isGm)).then(add)}>Add files…</button>
        <span className="grow" />
        <button className="quiet" data-act="files-refresh" title="Read the list again" aria-label="Read the list again" disabled={!reachable} onClick={() => void workspace.refresh()}>↻</button>
      </div>
      {naming !== null && (
        <form className="files-name" onSubmit={(e) => { e.preventDefault(); void createNote(naming); }}>
          <input autoFocus data-files-newname placeholder="Name of the note" value={naming} maxLength={90} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
          <span className="dim small">.md</span>
          <button className="primary" data-act="file-create" disabled={busy}>Create</button>
        </form>
      )}
      <div className="files-list" data-files-list={files?.length ?? (reachable ? 'loading' : 'paused')}>
        {backup?.error && <div role="alert" className="files-alarm">{backup.error}</div>}
        {!!backup?.refused.size && !backup.error && <div role="status" className="small bad-text">{backup.status}</div>}
        {backup && (!!backup.missing.length || !!backup.conflicts.length) &&
          <div className="small dim" role="status">{backup.conflicts.length
            ? 'Some files differ. Select Restore from GM backup to compare versions.'
            : 'The GM has files missing from this device.'}</div>}
        {backup?.canUpload && backup.paused && <button className="quiet" data-act="backup-now" onClick={() => backup.backUpNow()}>Back up now</button>}
        <Outbox session={session} />
        {lastCopy && files?.some(f => f.name === lastCopy) &&
          <div role="status" className="file-options">Received “{lastCopy}”</div>}
        {adding.length > 0 && (
          <>
            <div className="files-group">Being added</div>
            {adding.map((a) => (
              <div key={a.id} className={'files-adding' + (a.failed ? ' bad' : '')} data-file-adding={a.name} data-state={a.failed ? 'failed' : 'going'}>
                <span className="files-icon">{ICON[a.kind]}</span>
                <span className="files-what">
                  <span className="files-fname">{a.name}</span>
                  {going(a)}
                  {!a.failed && <span className="files-bar busy" role="progressbar" aria-label={`Saving ${a.name}`}><i /></span>}
                </span>
                {a.failed && (
                  <span className="files-adding-acts">
                    <button className="quiet" data-act="file-add-retry" disabled={!reachable} onClick={() => void uploads.retry(a.id)}>Try again</button>
                    <button className="quiet" data-act="file-add-remove" onClick={() => uploads.remove(a.id)}>Remove</button>
                  </span>
                )}
              </div>
            ))}
          </>
        )}
        {files === null && reachable && !note && !workspace.listError && <div className="empty-line chat-empty">Loading…</div>}
        {[...unsaved.notes].map(([name, draft]) => !files?.some(f => f.name === name) &&
          <button key={name} className="quiet" data-recover-note={name}
            onClick={() => open({ name, at: draft.snapshot().base, bytes: new Blob([draft.text]).size })}>
            Reopen unsaved edits to {name}
          </button>)}
        {files?.length === 0 && !unsaved.notes.size && (
          <div className="empty-line chat-empty">Drop files here or create a note.</div>
        )}
        {files && GROUPS.map((g) => {
          const these = files.filter((f) => g.kinds.includes(kindOf(f.name)!));
          if (!these.length) return null;
          return (
            <Fragment key={g.title}>
              <div className="files-group">{g.title}</div>
              {these.map(row)}
            </Fragment>
          );
        })}
        {/* After the rows it speaks about, not before them (2026-12-19). */}
        {more > 0 && <div className="empty-line files-more" data-files-more>…and {more} more in your folder.</div>}
      </div>
    </div>
  );

  const openPart = opened ? (
    <Opened
      key={opened.name}
      workspace={workspace}
      entry={opened}
      wide={wide}
      onWide={onSize && !wide ? () => onSize('wide') : undefined}
      onBack={() => leave(() => { workspace.open(null); void workspace.refresh(); })}
      onMoved={(e) => { workspace.open(e); void workspace.refresh(); }}
      onDropped={() => { workspace.open(null); void workspace.refresh(); }}
    />
  ) : wide ? (
    <div className="files-open-view files-none">
      <div className="empty-line chat-empty">{files?.length ? 'Choose a file on the left to open it.' : 'Your files open here.'}</div>
    </div>
  ) : null;

  return (
    <aside
      className={wide ? 'files-panel files-wide' : 'chat files-panel'}
      data-files={isGm ? 'gm' : 'mine'}
      data-files-size={size}
      data-dropping={dropping ? '1' : undefined}
      style={wide ? undefined : { width }}
      onDragOver={(e) => { if (reachable && !changing && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={onDrop}
    >
      {!wide && handle}
      {dropping && <div className="chat-drop">📎 Drop to add to your files<span className="small" data-files-drop-limits>{limits}</span></div>}
      <div className="chat-head files-head">
        <b>Files</b>
        <span className="grow" />
        {onSettings && <button className="quiet" data-act="file-settings" disabled={isGm ? busy : !!storageBlocked} title={isGm ? undefined : storageBlocked} onClick={() => onSettings()}>File settings</button>}
        {!onSettings && session.files.personal && reachable && !changing && (
          <button className="files-change" data-act="files-change" disabled={!!storageBlocked}
            title={storageBlocked || 'Choose where to keep files'} onClick={() => setChanging(true)}>Change file location…</button>
        )}
        {onSize && (wide
          ? <button className="quiet files-size" data-act="files-size" data-size="side" title="Move the files into the side panel; the table comes back to the middle" onClick={() => onSize('side')}>⤡ To the side</button>
          : <button className="quiet files-size" data-act="files-size" data-size="wide" title="Show the files over the middle of the table; the faces go to a strip on top" onClick={() => onSize('wide')}>⤢ Open wide</button>)}
        {wide && onClose && <button className="quiet" data-act="files-close" title="Close the files" aria-label="Close the files" onClick={onClose}>✕</button>}
        {session.files.personal && reachable && !changing && storageBlocked && (
          <span className="dim small files-reason">{storageBlocked}</span>
        )}
      </div>
      {historyWarning && <div className="files-alarm" role="alert">
        {historyWarning}
        <button className="quiet" onClick={() => workspace.dismissHistoryWarning()}>Dismiss</button>
      </div>}
      {rejected && <div className="files-alarm" data-files-note role="alert">
        <span className="files-alarm-words">{rejected}</span>
        <button onClick={() => workspace.dismissRejected()}>Dismiss</button>
      </div>}
      {(note || workspace.listError) && <div className="chat-note files-note" data-files-note>{note || workspace.listError}</div>}
      {asking && (
        <div className="files-confirm" data-files-confirm="leave">
          Your changes to “{asking.name}” are not saved: {asking.why === 'changed' ? "the file was changed in your folder." : asking.why === 'missing' ? "the file was renamed or deleted in your folder." : errorText(asking.why, asking.name)}{' '}
          <button className="quiet" data-act="file-leave-stay" onClick={() => setAsking(null)}>Stay</button>{' '}
          <button className="quiet" data-act="file-leave-ok" onClick={() => { const then = asking.then; setAsking(null); then(); }}>Leave</button>
          <div className="small dim">If you leave, your text is kept on this page until you open the note again or close the page.</div>
        </div>
      )}
      {session.files.personal && (!reachable || changing) ? (
        <LocationChoice session={session} storage={session.files.personal} done={() => setChanging(false)} />
      ) : <div className="files-body">{listPart}{openPart}</div>}
    </aside>
  );
}

/** One file opened: a note (editor or reading view), a picture, a PDF, or music (a line about it). */
function Opened({ workspace, entry, wide, onWide, onBack, onMoved, onDropped }: {
  workspace: FileWorkspace; entry: FileEntry; wide: boolean;
  /** Open the files wide (offered in the side size where a file is hard to read in a column: a PDF). */
  onWide?: () => void;
  onBack: () => void; onMoved: (e: FileEntry) => void; onDropped: () => void;
}) {
  const kind = kindOf(entry.name)!;
  const [state, setState] = useState<{ draft?: NoteDraft; url?: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [big, setBig] = useState(false);
  const [n, reload] = useState(0);
  useEffect(() => {
    if (kind === 'music' || kind === 'board') return;
    let alive = true;
    let url: string | undefined;
    setProblem(undefined);
    // Hide the old text while reloading from disk.
    setState(null);
    const load = async () => {
      if (kind === 'note') {
        const draft = await workspace.openNote(entry.name);
        if (alive) setState({ draft });
      } else {
        const { blob } = await workspace.fileRead(entry.name);
        if (!alive) return;
        url = URL.createObjectURL(new Blob([blob], { type: typeOf(entry.name) }));
        setState({ url });
      }
    };
    void load().catch(e => { if (alive) setProblem(words(e, entry.name)); });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [workspace, entry.name, kind, n]);

  const what = kind === 'note' ? 'Saved automatically as you write'
    : kind === 'pdf' ? 'a PDF can be read here, not changed'
    : kind === 'picture' ? 'click it to see it large'
    : '';
  const back = <button className="quiet files-back" data-act="file-back" title={wide ? 'Close this file' : 'Back to the list'} aria-label={wide ? 'Close this file' : 'Back to the list'} onClick={onBack}>{wide ? '✕' : '← Files'}</button>;

  return (
    <div className="files-open-view" data-file-open={entry.name} data-kind={kind}>
      <div className="files-open-head">
        {!wide && back}
        <span className="files-fname" title={entry.name}>{entry.name}</span>
        {wide && what && <span className="faint small files-what-line">{what}</span>}
        <span className="grow" />
        {state && <button className="quiet" data-act="file-download" title="Download the last saved version"
          onClick={() => void workspace.fileRead(entry.name).then(({ blob }) => download(blob, entry.name), e => setProblem(words(e, entry.name)))}>Download</button>}
        {wide && back}
      </div>
      {problem && <div className="chat-note files-note" data-files-note>{problem}</div>}
      {kind === 'music' && (
        <div className="files-music small" data-files-music>
          Play this file in a browser tab and share the tab’s audio from the music menu.
        </div>
      )}
      {kind === 'picture' && state?.url && (
        <>
          <button className="files-picture" data-act="file-picture" title="Open large" onClick={() => setBig(true)}><img src={state.url} alt={entry.name} data-file-img /></button>
          {big && <BigPicture url={state.url} name={entry.name} onClose={() => setBig(false)} />}
        </>
      )}
      {kind === 'pdf' && state?.url && (
        <div className="files-pdf" data-file-pdf>
          {onWide && <button className="files-pdf-wide" data-act="file-pdf-wide" title="A PDF is hard to read in a narrow column" onClick={onWide}>⤢ Open wide to read it</button>}
          {/* The browser's own PDF viewer (the GM, 2026-12-19: "inside the file view"); the bytes are typed as a PDF, never as a page. */}
          <iframe src={state.url} title={entry.name} />
          <div className="small dim files-pdf-alt">Not showing? <a href={state.url} target="_blank" rel="noopener noreferrer" data-act="file-pdf-tab">Open it in a new tab</a>.</div>
        </div>
      )}
      {state?.draft && (
        <NoteEditor key={n} workspace={workspace} draft={state.draft} wide={wide} onReload={() => reload((x) => x + 1)} onMoved={onMoved} onDrop={onDropped} />
      )}
    </div>
  );
}

function BigPicture({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay lightbox" data-lightbox="file" onClick={onClose}>
      <img src={url} alt={name} />
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{name}</span>
        <button className="quiet" data-act="lightbox-close" onClick={onClose}>Close ✕</button>
      </div>
    </div>
  );
}

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

/**
 * The one saving sign (the GM, 2026-12-19: "saving should be obvious. Some icon with progress
 * bar should appear. AND FAILURES SHOULD BE EVEN MORE OBVIOUS"): the same words, icon and bar
 * wherever something is saved. Saving: a moving bar (or the share sent, when known). Saved:
 * the time, a full quiet bar. Typed, not sent yet: neutral. Not saved: red, in capitals, with
 * the seconds to the next try. `data-file-save` carries the state for automated checks.
 */
export function SaveSign({ state, savedAt, retryAt, progress }: { state: SaveState; savedAt?: number; retryAt?: number; progress?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state !== 'error' || retryAt === undefined) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [state, retryAt]);
  const secs = retryAt !== undefined ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : null;
  const words = state === 'saving' ? <>⟳ Saving…</>
    : state === 'saved' ? <>✓ Saved on this device{savedAt ? ` · ${hhmm(savedAt)}` : ''}</>
    : state === 'dirty' ? <>● Not saved yet</>
    : state === 'conflict' ? <>⚠ NOT SAVED · your choice below</>
    : <>⚠ NOT SAVED{secs !== null ? (secs > 0 ? ` · trying again in ${secs} s` : ' · trying again…') : ''}</>;
  const known = state === 'saving' && progress !== undefined;
  return (
    <span className={'save-sign ' + state} data-file-save={state} role="status" aria-live="polite" title={state === 'dirty' ? 'Saved by itself a moment after you stop typing' : undefined}>
      <span className="save-words">{words}</span>
      <span className={'save-bar' + (state === 'saving' && !known ? ' busy' : '')}><i style={known ? { width: `${Math.round(progress! * 100)}%` } : undefined} /></span>
    </span>
  );
}

function NoteEditor({ workspace, draft, wide, onReload, onMoved, onDrop }: {
  workspace: FileWorkspace; draft: NoteDraft; wide: boolean;
  onReload: () => void; onMoved: (e: FileEntry) => void; onDrop: () => void;
}) {
  const { name } = draft;
  const state = useSyncExternalStore(draft.subscribe, draft.snapshot);
  const { text, save, base } = state;
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    const flush = () => { if (draft.snapshot().save === 'dirty') void draft.flush(); };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', flush);
    return () => {
      gone.current = true;
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [draft]);

  // A second copy of a long note makes the browser lay out megabytes on every key.
  const split = wide && text.length <= MAX_FORMATTED;
  const shown = useDeferredValue(split ? text : '');
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState<string>();
  const retryAt = state.save === 'error' ? state.retryAt : undefined;
  const [saveAs, setSaveAs] = useState('');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [history] = useState(() => new TextHistory(text));
  const [versions, setVersions] = useState<NoteVersion[]>();
  useEffect(() => { if (save !== 'saved') setVersions(undefined); }, [save]);
  const [restoring, setRestoring] = useState(false);
  const [savingAs, setSavingAs] = useState(false);
  const showVersions = async () => {
    if (versions) return setVersions(undefined);
    try {
      setVersions(await workspace.noteVersions(name));
    } catch {
      setProblem('Cannot read previous versions. Check folder access.');
    }
  };
  const recover = async (id: string) => {
    setRestoring(true);
    try {
      const restored = await workspace.restoreVersion(name, id);
      if (!gone.current) onMoved(restored);
    } catch (e) {
      setProblem(words(e, name));
      setRestoring(false);
    }
  };
  const box = useRef<HTMLTextAreaElement>(null);
  /** Where the caret goes after an undo or redo, set on the next render. */
  const caret = useRef<number | null>(null);
  const change = (v: string) => {
    history.record(v, Date.now());
    draft.edit(v);
  };

  const step = (back: boolean) => {
    if (restoring || savingAs) return;
    const before = draft.text;
    const v = back ? history.undo() : history.redo();
    if (v === null) return;
    caret.current = caretAfter(before, v);
    draft.edit(v);
  };

  // After an undo or redo the caret goes where the text changed, not to the end.
  useLayoutEffect(() => {
    const c = caret.current;
    caret.current = null;
    if (c !== null && box.current && document.activeElement === box.current) box.current.setSelectionRange(c, c);
  }, [text]);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      step(true);
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      step(false);
    }
  };

  /** Save under another name (a clash in letter case with another file): the new file is opened. */
  const writeAs = async (typed: string) => {
    if (savingAs) return;
    const to = cleanName(`${typed.trim().replace(/\.md$/i, '')}.md`);
    if (kindOf(to) !== 'note') return setProblem(errorText('name'));
    setSavingAs(true);
    try {
      const entry = await workspace.fileWrite(to, new Blob([draft.text], { type: 'text/plain' }));
      if (gone.current) return;
      draft.discard();
      onMoved(entry);
    } catch (e) {
      setProblem(words(e, to));
      setSavingAs(false);
    }
  };

  const copy = () => {
    navigator.clipboard.writeText(draft.text).then(() => setCopied('yes'), () => {
      // No clipboard (an older browser, or not allowed): select the text, to copy by hand.
      setCopied('no');
      setPreview(false);
      box.current?.select();
    });
    setTimeout(() => setCopied(null), 4000);
  };

  const area = (
    <textarea
      ref={box}
      className="files-text"
      data-file-text
      value={text}
      spellCheck
      readOnly={restoring || savingAs}
      aria-label={`Text of ${name}`}
      onChange={(e) => change(e.target.value)}
      onKeyDown={onKey}
      placeholder={'# Title\n\nWrite in Markdown: **bold**, *italic*, - lists, [links](https://…)'}
    />
  );
  const editor = !split && preview ? <Markdown text={text} /> : area;
  return (
    <>
      <div className="files-tools files-edit-tools">
        {!split && <button className={'quiet' + (preview ? ' on' : '')} data-act="file-preview" aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? '✎ Edit' : '👁 Read'}</button>}
        <button className="files-step" data-act="file-undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.canUndo} onClick={() => step(true)}>↶</button>
        <button className="files-step" data-act="file-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!history.canRedo} onClick={() => step(false)}>↷</button>
        <button className="quiet" data-act="file-versions" disabled={save !== 'saved'} aria-expanded={!!versions} onClick={() => void showVersions()}>Versions</button>
        <span className="grow" />
        <SaveSign state={save} savedAt={base} retryAt={retryAt} />
      </div>
      {versions && <div className="chat-notice small file-versions">
        {versions.length ? 'Restore an earlier version as a separate copy.' : 'No earlier versions for this name yet.'}
        {versions.map(v => (
          <button key={v.id} className="quiet" data-act="file-restore" disabled={restoring || save !== 'saved'} onClick={() => void recover(v.id)}>
            {new Date(v.at).toLocaleString()}
          </button>
        ))}
      </div>}
      {save === 'error' && (
        <div className="files-alarm" role="alert" data-files-note data-files-failed>
          <span className="files-alarm-words"><b>⚠ {name} is NOT saved.</b> {state.save === 'error' && state.error}{retryAt && ' Your text stays on this page. Saving will retry automatically.'}</span>
          <span className="files-alarm-acts">
            <button className="files-alarm-main" data-act="file-save-now" title="Try to save it now" onClick={() => void draft.flush()}>Try now</button>
            <button data-act="file-copy-text" title="Copy the whole text, to keep it somewhere else" onClick={copy}>{copied === 'yes' ? 'Copied ✓' : 'Copy my text'}</button>
          </span>
          {copied === 'no' && <span className="small">Could not copy by itself: the text is selected, press Ctrl+C.</span>}
        </div>
      )}
      {state.save === 'conflict' && state.why === 'changed' && (
        <div className="chat-notice small" data-files-conflict="changed">
          {errorText('changed', name)}{' '}
          <button className="quiet" data-act="file-overwrite" onClick={() => void draft.flush(true)}>Save my edits</button>{' '}
          <button className="quiet" data-act="file-load-theirs" onClick={() => { draft.discard(); onReload(); }}>Reload from disk</button>
          <div className="dim">“Save my edits” writes your text over it. “Reload from disk” drops your changes since the last save.</div>
        </div>
      )}
      {state.save === 'conflict' && state.why === 'missing' && (
        <div className="chat-notice small" data-files-conflict="missing">
          “{name}” was renamed or deleted in your folder since you opened it.{' '}
          <button className="quiet" data-act="file-overwrite" onClick={() => void draft.flush(true)}>Save my edits</button>{' '}
          <button className="quiet" data-act="file-drop-mine" onClick={() => { draft.discard(); onDrop(); }}>Discard edits</button>
          <div className="dim">“Save my edits” saves your text as “{name}” again. “Discard edits” closes the note without saving.</div>
        </div>
      )}
      {state.save === 'conflict' && state.why === 'exists' && (
        <form className="chat-notice small" data-files-conflict="exists" onSubmit={(e) => { e.preventDefault(); void writeAs(saveAs); }}>
          Another file has the name “{name}” in other capital letters, so this note cannot be saved under it. Save it as:{' '}
          <input data-files-saveas disabled={savingAs} value={saveAs} maxLength={90} placeholder="Another name" onChange={(e) => setSaveAs(e.target.value)} />
          <span className="dim">.md</span>{' '}
          <button className="quiet" data-act="file-save-as" disabled={savingAs || !saveAs.trim()}>{savingAs ? 'Saving…' : 'Save'}</button>
        </form>
      )}
      {problem && save !== 'error' && <div className="chat-note files-note" data-files-note>{problem}</div>}
      {wide ? <div className="files-split">{editor}{split && <Markdown text={shown} />}</div> : editor}
    </>
  );
}

/**
 * A note drawn from its Markdown as React elements: no HTML is ever made from the text. A
 * note over MAX_FORMATTED characters is shown as plain text unless asked for (review of
 * N11): reading is bounded, but a huge note from someone else need not cost the GM's page.
 */
export function Markdown({ text }: { text: string }) {
  const [anyway, setAnyway] = useState(false);
  if (text.length > MAX_FORMATTED && !anyway) {
    return (
      <div className="files-md" data-file-md="plain">
        <div className="chat-notice small">This note is long, so it is shown as plain text. <button className="quiet" data-act="file-format" onClick={() => setAnyway(true)}>Show formatted</button></div>
        <pre className="files-plain">{text}</pre>
      </div>
    );
  }
  return <div className="files-md" data-file-md>{parseMarkdown(text).map((b, i) => <MdBlock key={i} b={b} />)}</div>;
}

function MdBlock({ b }: { b: Block }): ReactNode {
  switch (b.t) {
    case 'h': {
      const H = `h${b.level}` as 'h1';
      return <H><MdInline kids={b.kids} /></H>;
    }
    case 'p': return <p><MdInline kids={b.kids} /></p>;
    case 'hr': return <hr />;
    case 'code': return <pre><code>{b.text}</code></pre>;
    case 'quote': return <blockquote>{b.blocks.map((x, i) => <MdBlock key={i} b={x} />)}</blockquote>;
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i} className={it.check !== undefined ? 'task' : undefined}>
          {it.check !== undefined && <input type="checkbox" checked={it.check} readOnly disabled />}<MdInline kids={it.kids} />
        </li>
      ));
      return b.ordered ? <ol start={b.start}>{items}</ol> : <ul>{items}</ul>;
    }
  }
}

function MdInline({ kids }: { kids: Inline[] }): ReactNode {
  return kids.map((k, i) => {
    switch (k.t) {
      case 'text': return <Fragment key={i}>{lines(k.text)}</Fragment>;
      case 'code': return <code key={i}>{k.text}</code>;
      case 'strong': return <strong key={i}><MdInline kids={k.kids} /></strong>;
      case 'em': return <em key={i}><MdInline kids={k.kids} /></em>;
      case 'del': return <del key={i}><MdInline kids={k.kids} /></del>;
      case 'link': return (
        <Fragment key={i}>
          <a href={k.href} target="_blank" rel="noopener noreferrer nofollow"><MdInline kids={k.kids} /></a>
          {/* The text names one address, the link leads to another: say where it really goes. */}
          {k.host && <span className="files-host" data-link-host title="Where this link really leads"> ({k.host})</span>}
        </Fragment>
      );
    }
  });
}

/** Line breaks inside a paragraph stay line breaks, as people expect in notes. */
function lines(text: string): ReactNode {
  const parts = text.split('\n');
  return parts.map((p, i) => <Fragment key={i}>{i > 0 && <br />}{p}</Fragment>);
}
