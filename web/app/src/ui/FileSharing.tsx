import { features } from '../config';
import { saveSyncPreferences, syncPreferences } from '../state/replicas';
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
 * While peer sync is switched off, a person's files exist in one place only.
 * The app says so where the person chooses that place and where they manage it.
 */
export function NoBackup({ where = 'on this device', canExport }: { where?: string; canExport?: boolean }) {
  if (features.peerSync) return null;
  return <p className="banner no-backup" role="note" data-no-backup>
    <strong>Your files are not backed up anywhere.</strong> They exist only {where}. Keep your own copy of anything important{canExport ? ': Export all files saves everything as one file.' : '.'}
  </p>;
}

export function LocationChoice({ storage, syncMine, done }: { storage: PersonalFiles; syncMine?: boolean; done: (changed: boolean) => void }) {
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
      {syncMine && <span>Peer sync is on. The GM and other players who store copies can read synced files. You can turn it off in File settings.</span>}
      {!storage.host && <NoBackup />}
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
          <button className="primary" data-act="copy-accept" onClick={() => copies.accept(c.from, c.id)}>Accept</button>{' '}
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

export function SyncOptions({ session, scope }: { session: Session | null; scope?: string }) {
  const sync = session?.sync;
  const [free, setFree] = useState<number>();
  const [error, fail] = useState('');
  const [, update] = useState(0);
  useLayoutEffect(() => session?.subscribe(() => update(n => n + 1)), [session]);
  if (!features.peerSync) {
    const mine = session?.personal;
    if (mine?.host) return <NoBackup canExport where={mine.inBrowser ? 'in this browser on this device' : `in the folder ${mine.location} on this device`} />;
    return scope ? <NoBackup where="in your game folder on this device" /> : null;
  }
  if (!sync && !scope) return null;
  const prefs = !sync && scope ? syncPreferences(scope, 'gm') : undefined;
  const { mine, host, last } = (sync ?? prefs!).flags;
  function set(key: 'mine' | 'host', value: boolean) {
    if (sync) sync.set(key, value);
    else if (prefs) {
      try {
        saveSyncPreferences(prefs.key, { [key]: value });
        fail('');
        update(n => n + 1);
      } catch { fail('Could not save your sync choices.'); }
    }
  }
  return <details className="file-options sync-options" data-sync onToggle={e => {
    if (e.currentTarget.open) void navigator.storage?.estimate?.().then(r => {
      if (r.quota !== undefined) setFree(Math.max(0, r.quota - (r.usage ?? 0)));
    }).catch(() => undefined);
  }}>
    <summary>Peer sync · {mine || host ? sync?.paused ? 'paused' : 'on' : 'off'}</summary>
    {session?.personal && <small>Send a copy works even with peer sync off.</small>}
    <p>Trusted permanent players and the GM can keep copies. Anyone with access to their browser storage could read them.</p>
    <label><input type="checkbox" data-act="sync-mine" checked={mine} onChange={e => set('mine', e.target.checked)} /> Sync my files</label>
    <small>Notes, pictures and PDFs up to 3.2 MB each. Deletions stay local. Switching off leaves saved copies in place.</small>
    {!sync?.mobile && <label><input type="checkbox" data-act="sync-host" checked={host} onChange={e => set('host', e.target.checked)} /> Store copies for others in this browser (100 MB per seat)</label>}
    {free !== undefined && <div>Browser space left · ~{free >= 1_000_000_000 ? (free / 1_000_000_000).toFixed(1) + ' GB' : sizeText(free)}</div>}
    {(mine || host) && sync?.paused && <div>Low bandwidth mode pauses automatic sync.</div>}
    {!sync && <small>Sync runs while you are at the table.</small>}
    {error && <div role="alert">{error}</div>}
    {mine && sync && session && <>
      <div>{sizeText(sync.bytes)} eligible locally{sync.skipped ? ' · ' + sync.skipped + ' skipped' : ''}</div>
      <div role="status">{sync.status}</div>
      {last && <div>Last confirmation · {new Date(last).toLocaleString()}</div>}
      {sync.available.map(({ peer, file, conflict }) => <button key={JSON.stringify([peer, file.name])}
        data-recover={file.name} disabled={sync.busy || sync.paused} onClick={() => sync.restore(peer, file)}>
        {conflict ? 'Keep both' : 'Restore'} · {file.name} · {sizeText(file.bytes)} · {new Date(file.at).toLocaleString()}
        {' · '}{session.copyRecipients().find(p => p.id === peer)?.name ?? 'Peer'}
      </button>)}
      <button onClick={() => sync.retry()} data-act="sync-now">{sync?.paused ? 'Sync for one minute' : 'Check now'}</button>
    </>}
    {sync?.error && <div role="alert" className="bad-text">{sync.error}</div>}
  </details>;
}
