import { useLayoutEffect, useRef, useState } from 'react';
import { errorText, type FileEntry } from '../state/files';
import { sizeText } from '../state/chat';
import { FileProblem, type Session } from '../state/session';
import type { PersonalFiles } from '../state/personalFiles';
import type { StorageChange } from '../state/storageCopy';
import { StorageDialog } from './StorageDialog';

function message(e: unknown) {
  if (e instanceof FileProblem) return errorText(e.code);
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

/**
 * Files that no backup holds exist in one place only: the GM's own files, and a player's
 * until the first complete backup. The app says so where the person manages them.
 */
/** `needsLink`: a player whose personal link is from before the GM check. A new link turns the backup on. */
export function NoBackup({ where = 'on this device', canExport, needsLink }: { where?: string; canExport?: boolean; needsLink?: boolean }) {
  return <p className="banner no-backup" role="note" data-no-backup>
    <strong>Your files are not backed up anywhere.</strong> They exist only {where}. Keep your own copy of anything important{canExport ? ': Export all files saves everything as one file.' : '.'}
    {needsLink && <span data-backup-needs-link> To back up your files to the GM, ask the GM for a new personal link.</span>}
  </p>;
}

export function LocationChoice({ storage, backedUp, done }: { storage: PersonalFiles; backedUp?: boolean; done: (changed: boolean) => void }) {
  const [change, setChange] = useState<StorageChange<void>>();
  const choose = async (mode: Parameters<PersonalFiles['choose']>[0]) => {
    const before = storage.host;
    const target = await storage.choose(mode);
    if (target) setChange(target);
    else if (storage.host !== before) done(true);
  };
  return (
    <div className="file-options" data-storage>
      <b>{storage.host ? 'Change storage' : 'Where should your files live?'}</b>
      {storage.host && <span>Choose a location, then decide whether to copy your files.</span>}
      {backedUp
        ? <span data-backup-told>Your files are also copied to the GM’s game folder while you are both at the table. The GM can read them. You can switch this off in File settings.</span>
        : !storage.host && <NoBackup />}
      {storage.needsPermission && <button className="primary" disabled={storage.busy} onClick={() => void choose('reconnect')}>Reconnect {storage.location}</button>}
      <button className={storage.canPick && !storage.needsPermission ? 'primary' : ''} data-act="files-folder"
        disabled={!storage.canPick || storage.busy} onClick={() => void choose('folder')}>Choose folder…</button>
      <span className="small dim">{storage.canPick
        ? 'We create a separate folder for this seat inside the folder you choose.'
        : 'Folder selection is unavailable here. To choose a folder, open your personal link in desktop Chrome, Chromium or Edge.'}</span>
      <button className={storage.canPick ? '' : 'primary'} data-act="files-browser" disabled={storage.busy || storage.inBrowser}
        onClick={() => void choose('browser')}>{storage.inBrowser ? 'Using browser storage' : 'Use browser storage'}</button>
      <span className="small dim">Clearing site data can erase browser files and pending copies. Download important files for safekeeping.</span>
      {storage.error && <div className="bad-text" role="alert">{storage.error}</div>}
      {storage.host && <button className="quiet" disabled={storage.busy} onClick={() => done(false)}>Cancel</button>}
      {change && <StorageDialog change={change} current={storage.location} cancel={() => setChange(undefined)} done={() => done(true)} />}
    </div>
  );
}

export function ImportFiles({ session, refresh }: { session: Session; refresh: () => Promise<void> }) {
  const [files, list] = useState<FileEntry[]>();
  const [busy, setBusy] = useState(false);
  const [status, tell] = useState('');
  async function importFile(name?: string) {
    setBusy(true);
    tell('');
    try {
      if (!name) list(await session.legacyList());
      else {
        const saved = await session.importLegacy(name);
        await refresh();
        tell(`Saved a copy as “${saved.name}”.`);
        list(old => old?.filter(f => f.name !== name));
      }
    } catch (e) {
      tell(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="quiet" data-act="files-legacy" disabled={busy || (!files && !session.canAskGm)}
        title={session.canAskGm ? 'Older files saved with the GM' : 'Available when the GM is connected'}
        onClick={() => {
          if (!files) return void importFile();
          list(undefined);
          tell('');
        }}>{files ? 'Close import' : 'Import from GM'}</button>
      {files && <div className="file-options">
        <span>{files.length ? 'Choose a file. Its original stays with the GM.' : 'No more files to import.'}</span>
        {files.map(f => <button key={f.name} disabled={busy} className="quiet" data-import-file={f.name} onClick={() => void importFile(f.name)}>{f.name}</button>)}
      </div>}
      {busy && <span role="status">Loading…</span>}
      {status && <span role="status">{status}</span>}
    </>
  );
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
      <span className="small">Copies are independent. Delivery waits until you’re both here with Files set up, and they accept.</span>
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
        <div>
          <button className="primary" data-act="copy-accept" disabled={c.away}
            title={c.away ? 'The sender left the table. The file is offered again when they are back.' : undefined}
            onClick={() => copies.accept(c.from, c.id)}>Accept</button>{' '}
          <button className="quiet" data-act="copy-reject" onClick={() => copies.reject(c.from, c.id)}>Reject</button>
        </div>
      </div>)}
      {copies.declined.map(c => <div key={c.id} className="file-options" role="status" data-copy-declined={c.name}>
        <span>{people.find(p => p.id === c.to)?.name ?? 'The receiver'} rejected {c.name}. Your own file is unchanged.</span>
        <div><button className="quiet" data-act="copy-declined-ok" onClick={() => copies.dismiss(c.id)}>OK</button></div>
      </div>)}
      {!!copies.pending.length && (
        <details className="file-options" data-copy-outbox>
          <summary>Outbox · {copies.pending.length} pending</summary>
          <p>These copies wait in this browser. Come back here to finish delivery.</p>
          {copies.pending.map(c => {
            const recipient = people.find(p => p.id === c.to);
            const waiting = copies.waiting.get(c.id);
            const status = !recipient?.online ? 'offline' : waiting === 'setup' ? 'waiting for them to set up Files'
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

/** A new device, or a file that differs: said where the files are, not only in the settings. */
export function BackupNotice({ session, onSettings }: { session: Session; onSettings: () => void }) {
  const backup = session.backup;
  if (!backup?.flags.on || (!backup.missing.length && !backup.conflicts.length)) return null;
  const { missing, conflicts } = backup;
  return <>
    {missing.length > 0 && <div className="file-options" data-backup-notice="missing">
      <span>{missing.length === 1 ? 'One file is' : `${missing.length} files are`} in your backup with the GM and not on this device.</span>
      <div>
        <button className="primary" data-act="backup-restore-all" disabled={backup.busy} onClick={() => backup.restoreAll()}>Restore all my files</button>{' '}
        <button className="quiet" onClick={onSettings}>Show them</button>
      </div>
    </div>}
    {conflicts.length > 0 && <div className="file-options" data-backup-notice="conflict">
      <span>{conflicts.length === 1 ? `${conflicts[0].name} differs` : `${conflicts.length} files differ`} here and in your backup with the GM.</span>
      <div><button className="primary" data-act="backup-choose" onClick={onSettings}>Choose which to keep</button></div>
    </div>}
  </>;
}

/** A permanent player's backup to the GM (F17): the choice, what it did, and what can be fetched back. */
export function BackupOptions({ session }: { session: Session }) {
  const backup = session.backup;
  const [, update] = useState(0);
  useLayoutEffect(() => session.subscribe(() => update(n => n + 1)), [session]);
  const mine = session.personal;
  const unprotected = mine?.host && !backup?.covers
    && <NoBackup canExport needsLink={session.backupNeedsLink}
      where={mine.inBrowser ? 'in this browser on this device' : `in the folder ${mine.location} on this device`} />;
  if (!backup) return unprotected || null;
  const { conflicts, missing, gone, older, skipped, limit } = backup;
  const on = backup.flags.on;
  const state = !on ? 'off' : backup.off ? 'the GM takes none' : conflicts.length ? 'needs your answer'
    : backup.paused ? 'waits in Low bandwidth mode' : 'on';
  return <>
    {unprotected}
    <details className="file-options backup-options" data-backup open={on && (conflicts.length > 0 || missing.length > 0) ? true : undefined}>
      <summary>Backup to the GM · {state}</summary>
      <p>Your files are copied to the GM’s game folder while you are both at the table. They are ordinary files there: the GM can read them.</p>
      <label><input type="checkbox" data-act="backup-on" checked={on} onChange={e => backup.set(e.target.checked)} /> Back up my files to the GM</label>
      {!on && <small>The backup already with the GM stays as it is.</small>}
      {on && <>
        <div role="status" data-backup-status>{backup.status}</div>
        {backup.flags.last !== undefined && <div data-backup-last>Last complete backup · {when(backup.flags.last)}</div>}
        <div>{sizeText(backup.bytes)} on this device{limit ? ` · the GM keeps up to ${sizeText(limit.bytes)} and ${limit.files} files` : ''}</div>
        {skipped.length > 0 && <div data-backup-skipped>Not backed up, too large or not a note, picture or PDF: {skipped.join(', ')}</div>}
        {conflicts.map(c => <div key={c.name} className="backup-choice" data-backup-conflict={c.name}>
          <span><b>{c.name}</b> differs here and in the backup.</span>
          <small>Here · {when(c.mine.at)}{c.mine.at > c.theirs.at ? ' · newer' : ''}</small>
          <small>In the backup · {when(c.theirs.at)}{c.theirs.at > c.mine.at ? ' · newer' : ''}</small>
          <div>
            <button data-act="backup-keep-mine" disabled={backup.busy} title="The backup gets the file as it is here" onClick={() => void backup.keep(c.name, 'mine')}>Keep mine</button>{' '}
            <button data-act="backup-keep-theirs" disabled={backup.busy} title="The file here is replaced by the one in the backup" onClick={() => void backup.keep(c.name, 'theirs')}>Keep the other</button>{' '}
            <button data-act="backup-keep-both" disabled={backup.busy} title="The backup’s file is saved here under another name" onClick={() => void backup.keep(c.name, 'both')}>Keep both</button>
          </div>
        </div>)}
        {missing.length > 0 && <div className="backup-choice" data-backup-missing>
          <span>In the backup and not on this device:</span>
          {missing.map(f => <button key={f.name} data-backup-restore={f.name} disabled={backup.busy} onClick={() => backup.restore(f)}>
            Restore · {f.name} · {sizeText(f.bytes)} · {when(f.at)}
          </button>)}
          <button className="primary" data-act="backup-restore-all" disabled={backup.busy} onClick={() => backup.restoreAll()}>Restore all my files</button>
        </div>}
        {gone.length > 0 && <details data-backup-gone>
          <summary>Deleted files · kept for 30 days</summary>
          {gone.map(f => <button key={f.name + f.since} data-backup-restore-gone={f.name} disabled={backup.busy} onClick={() => backup.restore(f)}>
            Restore · {f.name} · deleted {when(f.since ?? 0)}
          </button>)}
        </details>}
        {older.length > 0 && <details data-backup-older>
          <summary>Earlier versions</summary>
          <small>The backup keeps one version from before the last change of each file. It comes back as a separate file.</small>
          {older.map(f => <button key={f.name} data-backup-restore-old={f.name} disabled={backup.busy} title={`${f.name} as of ${when(f.at)}`} onClick={() => backup.restore(f)}>
            {f.name} · Restore the version from before the last change
          </button>)}
        </details>}
        <button data-act="backup-now" onClick={() => backup.now()}>{backup.paused ? 'Back up now' : 'Check now'}</button>
      </>}
      {backup.error && <div role="alert" className="bad-text">{backup.error}</div>}
    </details>
  </>;
}
