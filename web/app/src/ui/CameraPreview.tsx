import { useEffect, useRef, useState } from 'react';
import { BACKGROUND_LABELS, BACKGROUND_OFF, type CameraBackground } from '../rtc/cameraBackground';
import { CameraPicture } from '../state/cameraPicture';
import { kindOf } from '../state/files';
import { CameraPictures, pictureError, remember, type CameraFiles } from './CameraPictures';
import { prepareFilePicture } from './filePicture';
import { NothingIcon, PhotoIcon } from './icons';
import { useCameraPreview, type PreviewSource } from './useCameraPreview';

export type { CameraFiles } from './CameraPictures';

interface Props extends PreviewSource {
  files?: CameraFiles;
  onSaveError?: (message: string) => void;
  onApply?: (setting: CameraBackground) => Promise<boolean>;
  onClose: () => void;
}

type Operation = 'idle' | 'reading' | 'applying' | 'saving' | 'applied';

export function CameraPreview(props: Props) {
  const { files, onSaveError, liveCamera, onApply, onClose } = props;
  const box = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const pending = useRef(0);
  const [draft, setDraft] = useState(props.background ?? BACKGROUND_OFF);
  const [operation, setOperation] = useState<Operation>('idle');
  const [readError, setReadError] = useState('');
  const [applyProblem, setApplyProblem] = useState('');
  const applying = operation === 'applying';
  const busy = applying || operation === 'reading' || operation === 'saving';
  const { video, size, problem, matches, ready } = useCameraPreview(props, applying ? undefined : draft);
  const { mode } = draft;
  const selection = 'image' in draft ? draft.image : undefined;

  useEffect(() => { box.current!.showModal(); }, []);

  function edit(next: CameraBackground) {
    setDraft(next);
    setOperation('idle');
    setReadError('');
    setApplyProblem('');
  }

  function choose(image: CameraPicture) {
    edit({ mode: mode === 'green' ? 'green' : 'image', image });
  }

  async function importImage(file?: File) {
    if (!file || applying || operation === 'saving' || !onApply) return;
    const token = ++pending.current;
    setOperation('reading');
    setReadError('');
    try {
      if (kindOf(file.name) !== 'picture') throw new Error('Choose a JPG, PNG, GIF or WebP image.');
      const { name, blob } = await prepareFilePicture(file);
      if (token === pending.current) choose(new CameraPicture(new File([blob], name, { type: blob.type })));
    } catch (reason) {
      if (token !== pending.current) return;
      setOperation('idle');
      setReadError(pictureError(reason));
    }
  }

  async function apply() {
    if (!onApply || busy) return;
    setOperation('applying');
    setApplyProblem('');
    const save = files?.filesReachable && selection && !selection.stored;
    try {
      if (!await onApply(draft)) {
        setOperation('idle');
        setApplyProblem('The camera changed. Try applying the background again.');
        return;
      }
    } catch (error) {
      setOperation('idle');
      setApplyProblem((error as Error).message || 'Could not apply the camera background.');
      return;
    }

    // Once published, closing the dialog is safe even if disk I/O is still pending.
    if (files && selection) {
      if (selection.stored) remember(files, selection.stored);
      else if (save) {
        setOperation('saving');
        try { remember(files, await selection.save(files.workspace)); }
        catch (reason) {
          const message = 'Background applied, but the picture was not saved. ' + pictureError(reason);
          if (box.current?.open) setApplyProblem(message);
          else onSaveError?.(message);
        }
      }
    }
    setOperation('applied');
  }

  const visibility = liveCamera === undefined ? 'Only you see this preview.'
    : `Camera is ${liveCamera ? 'on' : 'off'} at the table. Only you see this preview.`;
  return <dialog ref={box} className={'board-files camera-preview' + (onApply ? ' with-effects' : '')} aria-label="Camera preview"
    onClose={onClose} onCancel={e => { if (applying) e.preventDefault(); }}
    onKeyDown={e => e.stopPropagation()}
    onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
    onDrop={e => { e.preventDefault(); e.stopPropagation(); void importImage(e.dataTransfer.files[0]); }}
    onPaste={e => {
      if (e.clipboardData.files.length) { e.preventDefault(); e.stopPropagation(); void importImage(e.clipboardData.files[0]); }
    }}>
    <div className="camera-files-head">
      <h2>{onApply ? 'Backgrounds & effects' : 'Camera preview'}</h2>
      <button type="button" className="quiet" aria-label="Close preview" disabled={applying} onClick={() => box.current?.close()}>✕</button>
    </div>
    <div className="camera-layout">
      <div className="camera-view">
        <video ref={video} autoPlay muted playsInline hidden={!ready || !!problem} />
        {problem && <div role="alert">{problem}</div>}
        <div role="status" className="small dim">
          {!problem && (operation === 'saving' ? 'Saving picture… ' : operation === 'applied' ? 'Background applied. ' : size ? `${size} · `
            : applying ? 'Applying… ' : 'Preparing preview… ')}
          {visibility}
        </div>
      </div>
      {onApply && <fieldset className="camera-effects" disabled={busy}>
        <strong>Background</strong>
        <div className="camera-tiles">
          {(['off', 'soft', 'blur'] as const).map(value =>
            <button type="button" key={value} data-effect={value} aria-pressed={mode === value}
              onClick={() => edit({ mode: value })}>
              <span className="effect-icon" aria-hidden>{value === 'off' ? <NothingIcon/> : <PhotoIcon/>}</span>
              {BACKGROUND_LABELS[value]}
            </button>)}
        </div>
        <CameraPictures files={files} selection={selection} select={choose} upload={() => upload.current?.click()} />
        <input ref={upload} hidden type="file" accept=".jpg,.jpeg,.png,.gif,.webp" onChange={e => {
          void importImage(e.target.files?.[0]); e.target.value = '';
        }}/>
        {operation === 'reading' && <small>Reading image…</small>}
        {readError && <small role="alert">{readError}</small>}
        {selection && <div className="camera-files-head"><small>{selection.stored || selection.file.name}</small>
          <button type="button" className="quiet" onClick={() => edit(mode === 'green' ? { mode } : BACKGROUND_OFF)}>Remove</button>
        </div>}
        <small className="dim">{selection && !selection.stored
          ? files?.filesReachable ? files.backup?.flags.on
              ? 'Apply saves the picture to My files. The backup copies it to the GM’s game folder.'
              : 'Apply saves this picture to My files.'
            : 'This picture will only be used during this call.'
          : 'Drop a picture here or paste from the clipboard.'}</small>
        <label><input type="checkbox" data-effect="green" checked={mode === 'green'}
          onChange={e => edit(e.target.checked ? { mode: 'green', image: selection }
            : selection ? { mode: 'image', image: selection } : BACKGROUND_OFF)} /> I have a green screen</label>
      </fieldset>}
    </div>
    {onApply && <div className="small dim">Backgrounds reset to Off when you rejoin. Applying an effect keeps your camera off on the next join.</div>}
    {applyProblem && <div role="alert">{applyProblem}</div>}
    <div className="camera-actions">
      <button type="button" disabled={applying} onClick={() => box.current?.close()}>{operation === 'saving' || operation === 'applied' || !onApply ? 'Close' : 'Cancel'}</button>
      {onApply && <button className="primary" type="button" data-act="apply-camera-background" disabled={!ready || !!problem || busy || matches} onClick={() => void apply()}>
        {applying ? 'Applying…' : 'Apply to camera'}
      </button>}
    </div>
  </dialog>;
}
