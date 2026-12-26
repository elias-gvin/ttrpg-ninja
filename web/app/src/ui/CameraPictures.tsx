import { useEffect, useRef, useState } from 'react';
import { kindOf, errorText, type FileEntry } from '../state/files';
import { FileProblem, type Session } from '../state/session';
import { CameraPicture } from '../state/cameraPicture';
import { FilesIcon } from './icons';

export type CameraFiles = Pick<Session, 'backup' | 'localFileScope' | 'filesReachable' | 'fileList' | 'fileRead' | 'saveLocalPicture' | 'filesRevision' | 'localPictureRevision'>;

export const pictureError = (reason: unknown) => reason instanceof FileProblem
  ? errorText(reason.code) : reason instanceof Error ? reason.message : 'Could not open this picture.';

const recentKey = (files: CameraFiles) => 'table.camera.recent.' + files.localFileScope;
function recent(files: CameraFiles): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(files)) ?? '[]');
    return Array.isArray(list) ? list.filter(n => typeof n === 'string').slice(0, 5) : [];
  } catch { return []; }
}
export function remember(files: CameraFiles, name: string) {
  try {
    localStorage.setItem(recentKey(files), JSON.stringify([name, ...recent(files).filter(n => n !== name)].slice(0, 5)));
  } catch { /* Files are still available if the browser blocks preferences. */ }
}

// Decode only the current page and release full-size pixels before showing the thumbnail.
function Picture({ files, entry, selected, pick }: {
  files: CameraFiles; entry: FileEntry; selected: boolean; pick: (s: CameraPicture) => void;
}) {
  const preview = useRef<HTMLCanvasElement>(null);
  const [picture, set] = useState<File>();
  const [error, fail] = useState('');
  useEffect(() => {
    let closed = false;
    async function read() {
      const { blob } = await files.fileRead(entry.name);
      if (closed) return;
      const bitmap = await createImageBitmap(blob, { resizeWidth: 256 });
      try {
        if (closed) return;
        const ctx = preview.current!.getContext('2d')!;
        const scale = Math.max(256 / bitmap.width, 160 / bitmap.height);
        const w = bitmap.width * scale, h = bitmap.height * scale;
        ctx.drawImage(bitmap, (256 - w) / 2, (160 - h) / 2, w, h);
        set(new File([blob], entry.name, { type: blob.type }));
      } finally { bitmap.close(); }
    }
    void read().catch(reason => { if (!closed) fail(pictureError(reason)); });
    return () => { closed = true; };
  }, [files, entry.name, entry.at]);
  return <button type="button" className="camera-picture" disabled={!picture || !!error}
    title={error || entry.name} aria-label={entry.name} aria-pressed={selected}
    onClick={() => picture && pick(new CameraPicture(picture, entry.name))}>
    <canvas ref={preview} width={256} height={160} hidden={!!error} />
    {error && 'Unavailable'}
    <span>{entry.name}</span>
  </button>;
}

const pageSize = 6;
export function CameraPictures({ files, selection, select, upload }: {
  files?: CameraFiles; selection?: CameraPicture; select: (next: CameraPicture) => void; upload: () => void;
}) {
  const [entries, list] = useState<FileEntry[]>([]);
  const [error, fail] = useState('');
  const [browse, open] = useState(false);
  const [refresh, reload] = useState(0);
  const [text, search] = useState('');
  const [page, go] = useState(0);
  const searchBox = useRef<HTMLInputElement>(null);
  const ready = files?.filesReachable;
  useEffect(() => {
    let closed = false;
    fail('');
    if (!files || !ready) { list([]); return; }
    void files.fileList().then(items => {
      if (!closed) list(items.filter(item => kindOf(item.name) === 'picture').sort((a,b) => b.at - a.at));
    }, reason => { if (!closed) fail(pictureError(reason)); });
    return () => { closed = true; };
  }, [files, ready, files?.filesRevision, files?.localPictureRevision, refresh]);
  useEffect(() => { if (browse) searchBox.current?.focus(); }, [browse]);
  const names = files ? recent(files) : [];
  const matches = entries.filter(e => e.name.toLowerCase().includes(text.toLowerCase()));
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const index = Math.min(page, last);
  const shown = browse ? matches.slice(index * pageSize, (index + 1) * pageSize)
    : names.flatMap(name => entries.filter(item => item.name === name));
  return <>
    <div className="camera-files-head">
      <strong>{browse ? 'My files' : 'Background image'}</strong>
      {ready && <button type="button" className="quiet" data-act="camera-files"
        onClick={() => { if (!browse) reload(n => n + 1); open(!browse); search(''); go(0); }}>
        <FilesIcon size={16}/> {browse ? 'Back' : 'My files'}
      </button>}
    </div>
    {browse && <input ref={searchBox} type="search" aria-label="Search pictures" placeholder="Search pictures"
      value={text} onChange={e => { search(e.target.value); go(0); }} />}
    {error && <small role="alert">{error}</small>}
    {browse && !shown.length && <small>No matching pictures.</small>}
    <div className="camera-tiles">
      {files && shown.map(entry => <Picture key={entry.name + '/' + entry.at} files={files} entry={entry}
        selected={selection?.stored === entry.name} pick={item => { select(item); open(false); }} />)}
      {!browse && <button type="button" className="camera-upload" onClick={upload}><span aria-hidden>＋</span>Upload</button>}
    </div>
    {browse && last > 0 && <div className="camera-files-head">
      <button type="button" className="quiet" disabled={!index} onClick={() => go(index - 1)}>Previous</button>
      {index + 1} / {last + 1}
      <button type="button" className="quiet" disabled={index >= last} onClick={() => go(index + 1)}>Next</button>
    </div>}
  </>;
}
