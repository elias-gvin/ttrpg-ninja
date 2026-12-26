import { useLayoutEffect, useRef, useState } from 'react';
import type { StorageChange } from '../state/storageCopy';

/** A choice is explicit even for an empty destination. Until then nothing has been written. */
export function StorageDialog<T>({ change, current, workspace, cancel, done }: {
  change: StorageChange<T>;
  current: string;
  workspace?: boolean;
  cancel: () => void;
  done: (result: T) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<'copy' | 'switch'>();
  const [count, setCount] = useState(0);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  const apply = async (action: 'copy' | 'switch') => {
    setBusy(action);
    let result: T;
    try {
      result = await change.apply(action, setCount);
    } catch (e) {
      const warning = action === 'copy' ? ' The destination may contain a partial copy.' : '';
      setError(`Still using the original location.${warning} ${e instanceof Error ? e.message : String(e)}`);
      setBusy(undefined);
      return;
    }
    done(result);
  };

  return (
    <dialog ref={dialog} className="card dialog storage-dialog" aria-labelledby="storage-title"
      onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); if (!busy) cancel(); }}>
      <h1 id="storage-title">{workspace ? 'Change workspace' : 'Change file location'}</h1>
      <dl>
        <dt>From</dt><dd>{current}</dd>
        <dt>To</dt><dd>{change.destination}</dd>
      </dl>
      {error ? <div role="alert" className="warn">{error}</div> : <>
        {change.occupied
          ? <p className="warn">This location already contains data. Switch to use what’s there, or choose an empty folder to copy your files.</p>
          : <p>{workspace
            ? 'Copy all games, settings, invitations, boards, logs and archived files. Keep this folder private. It contains room passwords.'
            : 'Copy this seat’s files, including note history and deleted files.'}</p>}
        <p className="dim">Your originals stay where they are. The two locations won’t sync. Pending sends stay in this browser.</p>
        {busy && <div role="status">{busy === 'copy' ? `Copying… ${count} ${count === 1 ? 'file' : 'files'} copied` : 'Switching…'}</div>}
        <button className={change.occupied ? '' : 'primary'} data-act="storage-copy"
          disabled={!!busy || change.occupied} onClick={() => void apply('copy')}>Copy files and switch</button>
        <button data-act="storage-switch" disabled={!!busy} onClick={() => void apply('switch')}>Use destination as it is</button>
      </>}
      <button className="quiet" data-act="storage-cancel" disabled={!!busy} onClick={cancel}>{error ? 'Close' : 'Cancel'}</button>
    </dialog>
  );
}
