import { cleanName, errorText, freeName, kindOf, limitFor, FileProblem } from '../state/files';
import { useEffect, useRef, useState } from 'react';
import type { Session } from '../state/session';
import { download } from './download';

export type BoardAction = 'open' | 'save';

export function BoardFiles({ session, mode, snapshot, close }: {
  session: Session; mode: BoardAction; snapshot: () => Blob; close: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [boards, list] = useState<string[]>([]);
  const [name, rename] = useState('');
  const [source, select] = useState<File | string>();
  const [pickerFailed, setPickerFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const saving = mode === 'save';
  useEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    let active = true;
    void session.files.workspace.fileList().then(files => {
      if (active) list(files.map(f => f.name).filter(n => kindOf(n) === 'board'));
    }, () => { if (active) fail('Could not read the game folder. Check access.'); });
    return () => { active = false; dialog.close(); };
  }, [session]);
  const stem = cleanName(name.replace(/\.excalidraw$/i, ''));
  const filename = freeName(stem || 'Board', 'excalidraw', boards);
  async function browse() {
    fail('');
    if (!session.pickBoard || pickerFailed) return input.current?.click();
    try {
      const file = await session.pickBoard();
      if (file) select(file);
    } catch {
      setPickerFailed(true);
      fail('Could not open the GM folder. Browse again to choose a file from this device.');
    }
  }
  async function submit(external = false) {
    setBusy(true);
    fail('');
    try {
      if (saving) {
        const blob = snapshot();
        if (external) download(blob, filename);
        else await session.files.workspace.fileWrite(filename, blob);
      } else if (source) {
        if (typeof source === 'string') await session.openOnBoard(source);
        else {
          if (kindOf(source.name) !== 'board' || source.size > limitFor('board', true)) throw new Error('Choose an .excalidraw file up to 50 MB.');
          await session.openOnBoard(source.name, source);
        }
      }
      close();
    } catch (e) {
      fail(e instanceof FileProblem ? errorText(e.code) : String(e));
      setBusy(false);
    }
  }
  return <dialog ref={box} className="board-files" data-board-files={mode}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    onKeyDown={e => e.stopPropagation()}>
    <form className="stack" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <h2>{saving ? 'Save board as' : 'Open board'}</h2>
      <small>Saved boards in this game · The current board autosaves separately.</small>
      {boards.length ? <select aria-label="Boards in this game" size={Math.min(5, boards.length + 1)}
        value={saving ? name : typeof source === 'string' ? source : ''}
        onChange={e => saving ? rename(e.target.value) : select(e.target.value)}>
        <option value="" disabled>{saving ? 'Use a name as a starting point' : 'Choose a board'}</option>
        {boards.map(n => <option key={n}>{n}</option>)}
      </select> : <small>No saved boards yet.</small>}
      {saving ? <>
        <label>Board name <input autoFocus data-board-name value={name} onChange={e => rename(e.target.value)} maxLength={90} /></label>
        <small>New file · {filename}</small>
        <button type="button" disabled={busy} onClick={() => void submit(true)}>Download a copy</button>
      </> : <>
        <button type="button" data-act="browse-board" disabled={busy} onClick={() => void browse()}>Browse files…</button>
        <input hidden ref={input} type="file" accept=".excalidraw" onChange={e => {
          const file = e.target.files?.[0];
          if (file) select(file);
          e.target.value = '';
        }} />
        <small>{source && <b>{typeof source === 'string' ? source : source.name} · </b>}{session.boardHidden ? 'The new scene stays hidden.' : 'Opening replaces the board for everyone.'} Save a copy first to keep the current scene.</small>
      </>}
      {error && <span role="alert">{error}</span>}
      <div className="row end">
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="primary" data-act="board-confirm" disabled={busy || (!saving && !source)}>
          {saving ? 'Save in GM files' : 'Replace board'}
        </button>
      </div>
    </form>
  </dialog>;
}
