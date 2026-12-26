import { useLayoutEffect, useRef, useState } from 'react';
import { errorText, type FileEntry } from '../state/files';
import { sizeText } from '../state/chat';
import { FileProblem, type Session } from '../state/session';
import type { PersonalFiles } from '../state/personalFiles';
import type { StorageChange } from '../state/storageCopy';
import type { Backup } from '../state/backup';
import { StorageDialog } from './StorageDialog';

function message(e: unknown) {
  if (e instanceof FileProblem) return errorText(e.code);
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

function BackupChoice({ session }: { session: Session }) {
  const { backup, personal } = session;
  if (!backup) return <p className="banner no-backup" role="note" data-no-backup>
    No automatic GM backup. Your files stay {personal?.host && personal.inBrowser ? 'in this browser on this device' : 'on this device'}.
    {session.backupNeedsLink && <span data-backup-needs-link> To back up your files, ask the GM for a new personal link.</span>}
  </p>;
  return <div data-backup-told>
    <label><input type="checkbox" data-act="backup-on" checked={backup.flags.on} onChange={e => backup.set(e.target.checked)} /> Back up my files to the GM</label>
    <small>The GM can read backed-up files. When enabled, backup runs while you’re both at the table.</small>
    {!backup.flags.on && <small data-no-backup>Backup off on this device. Earlier GM copies may remain.</small>}
    {backup.error && <div role="alert" className="bad-text">{backup.error}</div>}
  </div>;
}

export function LocationChoice({ storage, session, done }: { storage: PersonalFiles; session: Session; done: (changed: boolean) => void }) {
  const [change, setChange] = useState<StorageChange<void>>();
  const choose = async (mode: Parameters<PersonalFiles['choose']>[0]) => {
    const before = storage.host;
    const target = await storage.choose(mode);
    if (target) setChange(target);
    else if (storage.host !== before) done(true);
  };
  return (
    <div className="file-options" data-storage>
      <b>{storage.host ? 'Change file location' : 'Where should your files live?'}</b>
      {storage.host && <span>Choose a location, then decide whether to copy your files.</span>}
      {storage.host
        ? session.backup?.flags.on && <small>The GM can read files backed up from the new location. To turn backup off, cancel and use File settings.</small>
        : <BackupChoice session={session} />}
      {storage.needsPermission && <button className="primary" disabled={storage.busy} onClick={() => void choose('reconnect')}>Reconnect folder · {storage.location}</button>}
      <button className={storage.canPick && !storage.needsPermission ? 'primary' : ''} data-act="files-folder"
        disabled={!storage.canPick || storage.busy} onClick={() => void choose('folder')}>Choose folder…</button>
      <span className="small dim">{storage.canPick
        ? 'Recommended. Your files go in a separate folder for this seat.'
        : 'Folder selection is unavailable here. To choose a folder, open your personal link in desktop Chrome, Chromium or Edge.'}</span>
      <button className={storage.canPick ? '' : 'primary'} data-act="files-browser" disabled={storage.busy || storage.inBrowser}
        onClick={() => void choose('browser')}>{storage.inBrowser ? 'Using browser storage' : 'Use this browser'}</button>
      <span className="small dim">Clearing site data can erase browser files and pending copies. Download important files for safekeeping.</span>
      {!storage.host && session.backup && <span className="small">On a new device? Choose a location first, then use Recover files to check for GM backups.</span>}
      {storage.error && <div className="bad-text" role="alert">{storage.error}</div>}
      {storage.host && <button className="quiet" disabled={storage.busy} onClick={() => done(false)}>Cancel</button>}
      {change && <StorageDialog change={change} current={storage.location} cancel={() => setChange(undefined)} done={() => done(true)} />}
    </div>
  );
}

export function ImportFiles({ session }: { session: Session }) {
  const { workspace } = session;
  const [files, list] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, tell] = useState('');
  const available = session.canAskGm && session.filesReachable;
  const busy = loading || workspace.importing;
  async function load(name?: string) {
    setLoading(true);
    tell('');
    try {
      if (!name) {
        const entries = await session.legacyList();
        list(entries);
        if (!entries.length) tell('No older files to import.');
      } else {
        await session.importLegacy(name);
        list(old => old.filter(f => f.name !== name));
      }
    } catch (e) {
      tell(message(e));
    } finally {
      setLoading(false);
    }
  }
  return <details data-files-advanced>
    <summary>Advanced</summary>
    <button data-act="files-legacy" disabled={!available || busy} onClick={() => void load()}>Import older files from GM</button>
    {!available && <small>Available when the GM is connected.</small>}
    {available && files.length > 0 && <div className="file-options">
      <p>Choose a file. Its original stays with the GM.</p>
      {files.map(f => <button key={f.name} disabled={busy} className="quiet" data-import-file={f.name} onClick={() => void load(f.name)}>{f.name}</button>)}
    </div>}
    <div role="status" data-import-status>{busy ? 'Loading…' : status || workspace.importStatus}</div>
  </details>;
}

export function SendCopy({ session, name, close }: { session: Session; name: string; close: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { panel.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const [to, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const people = session.copyRecipients();
  const send = async () => {
    setBusy(true);
    try {
      await session.sendCopy(name, to);
      close();
    } catch (e) {
      fail(message(e));
      setBusy(false);
    }
  };
  return (
    <div className="file-options files-confirm" ref={panel}>
      <b>Send a copy of {name}</b>
      <span className="small">Each person gets an independent copy of this version. They can accept it when you’re both at the table. Their backup may give the GM a readable copy.</span>
      {people.map(p => (
        <label key={p.id} data-copy-recipient>
          <input type="checkbox" checked={to.includes(p.id)} disabled={busy}
            onChange={e => select(e.target.checked ? [...to, p.id] : to.filter(id => id !== p.id))} />
          <span>{p.name}{!p.online && ' · offline'}</span>
        </label>
      ))}
      {error && <span className="bad-text" role="alert">{error}</span>}
      <div>
        <button className="primary" data-act="copy-send" disabled={!to.length || busy} onClick={() => void send()}>Send</button>{' '}
        <button className="quiet" disabled={busy} onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

export function Outbox({ session }: { session: Session }) {
  const [error, fail] = useState('');
  const copies = session.copies;
  if (!copies) return null;
  const people = session.copyRecipients();
  return (
    <>
      {(error || copies.error) && <div className="files-alarm" role="alert">{error || copies.error}</div>}
      {copies.offers.map(c => <div key={c.id} className="file-options copy-offer" data-copy-offer={c.name}>
        <span><b>{people.find(p => p.id === c.from)?.name ?? 'Someone at the table'}</b> sent you {c.name} · {sizeText(c.bytes)}</span>
        <small>You’ll get your own copy. Existing files stay as they are.
          {session.backup?.flags.on && ' Your GM backup is on. The GM can read backed-up copies.'}</small>
        <div>
          <button className="primary" data-act="copy-accept" disabled={c.away}
            title={c.away ? 'The sender left the table. The file is offered again when they are back.' : undefined}
            onClick={() => copies.accept(c.from, c.id)}>Accept copy</button>{' '}
          <button className="quiet" data-act="copy-reject" onClick={() => copies.reject(c.from, c.id)}>Decline</button>
        </div>
      </div>)}
      {copies.declined.map(c => <div key={c.id} className="file-options" role="status" data-copy-declined={c.name}>
        <span>{people.find(p => p.id === c.to)?.name ?? 'The receiver'} rejected {c.name}. Your own file is unchanged.</span>
        <div><button className="quiet" data-act="copy-declined-ok" onClick={() => copies.dismiss(c.id)}>OK</button></div>
      </div>)}
      {!!copies.pending.length && (
        <details className="file-options" data-copy-outbox>
          <summary>Pending sends ({copies.pending.length})</summary>
          <p>Return to this table using this browser. Each copy waits until the recipient is here and accepts it.</p>
          {copies.pending.map(c => {
            const recipient = people.find(p => p.id === c.to);
            const waiting = copies.waiting.get(c.id);
            const status = !recipient?.online ? 'waiting for them to join' : waiting === 'setup' ? 'waiting for them to set up Files'
              : waiting === 'answer' ? 'waiting for them to accept'
              : waiting === 'save' ? 'save failed on their device, retrying' : 'awaiting receipt';
            return (
              <div key={c.id}>
                {c.name} → {recipient?.name ?? 'Unknown seat'} · <span className={waiting === 'save' ? 'bad-text' : ''}>{status}</span>{' '}
                <button className="quiet" onClick={() => void copies.cancel(c.id).catch(e => fail(message(e)))}>Cancel</button>
              </div>
            );
          })}
        </details>
      )}
    </>
  );
}

const when = (at: number) => new Date(at).toLocaleString();

function RestoreMissing({ backup }: { backup: Backup }) {
  const n = backup.missing.length;
  if (n > backup.restoreSlots) return <span>
    {n} missing files. Room for {backup.restoreSlots} more on this device. {backup.restoreSlots ? 'Choose individual files.' : 'Free up space to restore files.'}
  </span>;
  return <button className="primary" data-act="backup-restore-all" disabled={backup.busy} onClick={() => backup.restoreAll()}>
    Restore {n} missing {n === 1 ? 'file' : 'files'}
  </button>;
}

/** Actions worth showing next to the file list as soon as the GM answers. */
export function BackupNotice({ session, onSettings }: { session: Session; onSettings: () => void }) {
  const backup = session.backup;
  if (!backup) return null;
  const { missing, conflicts } = backup;
  return <>
    {missing.length > 0 && <div className="file-options" data-backup-notice="missing">
      <span>The GM has files missing from this device.</span>
      <div>
        <RestoreMissing backup={backup} />{' '}
        <button className="quiet" onClick={onSettings}>Review files</button>
      </div>
    </div>}
    {conflicts.length > 0 && <div className="file-options" data-backup-notice="conflict">
      <span>{conflicts.length === 1 ? `${conflicts[0].name} differs` : `${conflicts.length} files differ`} here and in your backup with the GM.</span>
      <div><button className="primary" data-act="backup-choose" onClick={onSettings}>Review differences</button></div>
    </div>}
  </>;
}

export function BackupOptions({ session }: { session: Session }) {
  const backup = session.backup;
  if (!backup) return <BackupChoice session={session} />;
  const { conflicts, missing, gone, older, skipped, limit, busy } = backup;
  const on = backup.flags.on;
  const checkOnly = !backup.canUpload;
  return <details className="file-options backup-options" data-backup open>
    <summary>Recover files · {backup.summary}</summary>
    <BackupChoice session={session} />
    {on && !backup.flags.last && <small data-no-backup>No complete backup confirmed yet.</small>}
    <div role="status" data-backup-status>{backup.status}</div>
    {backup.flags.last !== undefined && <small data-backup-last>Last complete backup · {when(backup.flags.last)}</small>}
    {limit && <small>{sizeText(backup.bytes)} here · GM limit {sizeText(limit.bytes)} and {limit.files} files</small>}
    {on && skipped.length > 0 && <div data-backup-skipped>Not backed up · {skipped.join(', ')}</div>}
    <button data-act="backup-now" disabled={busy} onClick={() => checkOnly ? backup.check() : backup.backUpNow()}>
      {checkOnly ? 'Check for GM backups' : 'Back up now'}
    </button>
    {conflicts.map(c => <div key={c.name} className="backup-choice" data-backup-conflict={c.name}>
      <b>{c.name} has two different versions</b>
      <small>This device · {when(c.mine.at)} · {sizeText(c.mine.bytes)}</small>
      <small>GM backup · {when(c.theirs.at)} · {sizeText(c.theirs.bytes)}</small>
      <button className="primary" data-act="backup-keep-both" disabled={busy || !backup.restoreSlots} onClick={() => void backup.keep(c.name, 'both')}>
        {backup.canUpload ? 'Keep both · save a separate copy' : 'Save GM copy separately'}
      </button>
      {!backup.restoreSlots && <small>Free up space to keep both.</small>}
      {backup.canUpload && <button data-act="backup-keep-mine" disabled={busy} onClick={() => void backup.keep(c.name, 'mine')}>Use this device’s version · replace GM backup</button>}
      <button data-act="backup-keep-theirs" disabled={busy} onClick={() => void backup.keep(c.name, 'theirs')}>Use GM backup · replace local file</button>
    </div>)}
    {missing.length > 0 && <div className="backup-choice" data-backup-missing>
      <b>Missing on this device</b>
      <RestoreMissing backup={backup} />
      {missing.map(f => <button key={f.name} data-backup-restore={f.name} disabled={busy || !backup.restoreSlots} onClick={() => backup.restore(f)}>
        Restore {f.name} · {sizeText(f.bytes)} · {when(f.at)}
      </button>)}
    </div>}
    {!backup.restoreSlots && (gone.length > 0 || older.length > 0) && <small>Free up space to restore deleted files or previous versions.</small>}
    {gone.length > 0 && <details data-backup-gone>
      <summary>Deleted files · last 100 for up to 30 days</summary>
      {gone.map(f => <button key={f.name + f.since} data-backup-restore-gone={f.name} disabled={busy || !backup.restoreSlots} onClick={() => backup.restore(f)}>
        Restore {f.name} · deleted {when(f.since ?? 0)}
      </button>)}
    </details>}
    {older.length > 0 && <details data-backup-older>
      <summary>Previous versions</summary>
      <small>Restore a previous GM backup as a separate file.</small>
      {older.map(f => <button key={f.name} data-backup-restore-old={f.name} disabled={busy || !backup.restoreSlots} onClick={() => backup.restore(f)}>
        Restore {f.name} · {when(f.at)}
      </button>)}
    </details>}
  </details>;
}
