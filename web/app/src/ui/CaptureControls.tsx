import { useEffect, useRef, useState } from 'react';
import { clipName, manifest, type Capture, type SavedClip } from '../state/capture';
import type { Session } from '../state/session';
import { download } from './download';

const size = (n: number) => (n / 1e6).toFixed(1) + ' MB';
type FolderPicker = { showDirectoryPicker(opts: { mode: 'readwrite'; id: string }): Promise<FileSystemDirectoryHandle> };

async function exportFolder(clips: SavedClip[]) {
  const parent = await (window as unknown as FolderPicker).showDirectoryPicker({ mode: 'readwrite', id: 'table-recordings' });
  const dir = await parent.getDirectoryHandle('recording-' + crypto.randomUUID(), { create: true });
  const write = async (name: string, blob: Blob) => {
    const target = await dir.getFileHandle(name, { create: true });
    const stream = await target.createWritable();
    await stream.write(blob);
    await stream.close();
  };
  for (const clip of clips) await write(clipName(clip), clip.blob);
  await write('manifest.json', manifest(clips));
  return dir.name;
}

function Library({ c }: { c: Capture }) {
  const [confirm, setConfirm] = useState<number>();
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const sessions = new Map<number, SavedClip[]>();
  for (const clip of c.clips) {
    if (!sessions.has(clip.period)) sessions.set(clip.period, []);
    sessions.get(clip.period)!.push(clip);
  }
  async function save(clips: SavedClip[]) {
    setBusy(true);
    setProgress('Exporting…');
    try { setProgress('Exported to ' + await exportFolder(clips)); }
    catch (e) { setProgress((e as Error).name === 'AbortError' ? '' : 'Export interrupted. Check the folder before trying again.'); }
    finally { setBusy(false); }
  }
  return <section>
    <strong>On this device · {size(c.bytes)} of 4 GB</strong>
    <p>These clips stay in this browser. Export them before clearing site data. Actual free space may be lower.</p>
    {progress && <p role="status">{progress}</p>}
    {[...sessions].reverse().map(([period, clips]) => <details key={period}>
      <summary>{new Date(period).toLocaleString()} · {clips.length} clips · {size(clips.reduce((n,x) => n + x.bytes, 0))}</summary>
      <div className="capture-actions">
        {'showDirectoryPicker' in window && <button data-act="export-clips" disabled={busy} onClick={() => void save(clips)}>Export to folder</button>}
        <button onClick={() => download(manifest(clips), 'session-' + period + '.json')}>Download manifest</button>
        {!busy && !c.request && !c.writing && (confirm !== period
          ? <button className="quiet" onClick={() => setConfirm(period)}>Delete…</button>
          : <><button className="danger" onClick={() => { void c.remove(clips); setConfirm(undefined); }}>Delete these clips from this device</button>
            <button onClick={() => setConfirm(undefined)}>Cancel</button></>)}
      </div>
      {clips.map(clip => <button key={clip.id} className="quiet clip" onClick={() => download(clip.blob, clipName(clip))}>
        ↓ {new Date(clip.start).toLocaleTimeString()} · {clip.owner === c.me ? 'Me' : clip.owner} · {clip.source} · {size(clip.bytes)} {clip.sent && '· sent'}
      </button>)}
    </details>)}
  </section>;
}

/** Sample only the drawing surface, never the surrounding GM controls or desktop. */
function useBoardCapture(c: Capture, session: Session, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | undefined;
    const output = document.createElement('canvas');
    output.width = 1280;
    output.height = 720;
    const ctx = output.getContext('2d');
    if (!ctx) return;
    const draw = () => {
      if (!session.boardOn) return;
      ctx.fillStyle = '#15161a';
      ctx.fillRect(0, 0, output.width, output.height);
      if (!stream && output.captureStream) {
        stream = output.captureStream(5);
        c.setBoard(stream);
      }
      if (session.boardHidden) {
        ctx.fillStyle = '#e8e6e3';
        ctx.font = '26px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('The GM is preparing the next scene…', 640, 360);
        return;
      }
      const surface = document.querySelector<HTMLCanvasElement>('[data-board="gm"] canvas.excalidraw__canvas:not(.interactive)');
      if (!surface?.width || !surface.height) return;
      const scale = Math.min(1280 / surface.width, 720 / surface.height);
      const w = surface.width * scale, h = surface.height * scale;
      // The static canvas already contains the displayed board colors.
      ctx.drawImage(surface, (1280 - w) / 2, (720 - h) / 2, w, h);
      const ink = document.querySelector<HTMLCanvasElement>('[data-board="gm"] .marks-layer:not([hidden])');
      if (ink?.width && ink.height) ctx.drawImage(ink, (1280-w)/2, (720-h)/2, w, h);
    };
    const timer = setInterval(draw, 200);
    return () => {
      clearInterval(timer);
      c.setBoard(undefined);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [c, session, enabled]);
}

export function CaptureControls({ capture: c, session, active }: { capture: Capture; session: Session; active: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shared, setShared] = useState(false);
  const [open, setOpen] = useState(false);
  const [, update] = useState(0);
  useEffect(() => { void c.load(); }, [c]);
  useBoardCapture(c, session, c.includeShared && session.boardOn);
  useEffect(() => {
    if (!c.recording) return;
    const timer = setInterval(() => update(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [c.recording]);
  const show = () => { setOpen(true); dialog.current?.showModal(); };
  const button = c.recording ? '● Recording' : c.invited ? 'Recording request' : c.pending ? 'Sending clips' :
    c.error ? 'Recording issue' : c.gm && active && !c.request ? 'Record' : 'Recordings';
  if (!c.gm && !open && !c.request && !c.clips.length && !c.error) return null;
  return <>
    <button className={'capture-toggle' + (c.recording || c.invited || c.error ? ' attention' : '')} onClick={show}
      data-act="recordings" aria-haspopup="dialog">{button}</button>
    <dialog ref={dialog} onClose={() => setOpen(false)} aria-label="Recordings" className="capture-dialog"
      onKeyDown={e => e.stopPropagation()}>
      <div className="capture-actions"><strong>Session recording</strong><span className="grow" />
        <button className="quiet" onClick={() => dialog.current?.close()}>Close</button></div>
      {c.error && <p role="alert">{c.error}</p>}
      {active && c.gm && !c.request && <>
        <p>Ask permanent players to record on their devices. Each person chooses whether to record and whether to send you clips.</p>
        <button onClick={() => c.ask()} data-act="request-recording">Request recording</button>
      </>}
      {c.request && <>
        {!c.gm && <p>The GM requested a recording. The GM can see your choice. You can stop at any time.</p>}
        {c.recording ? <>
          <p role="status">● Recording · {c.sources.join(', ') || 'Waiting for an active source…'}</p>
          {c.includeShared && session.boardOn && !c.sources.includes('board') && <p>Board capture has not started yet.</p>}
          <div className="capture-actions">
            <button className="danger" data-act="stop-recording" onClick={() => c.stop()}>Stop recording and uploads</button>
            {!c.gm && !session.saveData && c.uploading && <button onClick={() => c.stop(true)}>Finish and send remaining clips</button>}
          </div>
        </> : c.finishing ? <p>Recording has finished. Leave the table open until transfers finish.</p> : <>
          <p>Save your outgoing camera and microphone in short clips. Mute still applies. Closing the tab can lose the current clip.</p>
          {c.gm && <label><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Also record my board, screen share and music separately</label>}
          {!c.canStart && <p>This browser cannot record media here.</p>}
          <div className="capture-actions">
            <button disabled={!c.canStart || c.writing || !!c.pending} onClick={() => c.record(false, shared)} data-act="record-local">Record on this device</button>
            {!c.gm && !session.saveData && <button disabled={!c.canStart || c.writing || !!c.pending} onClick={() => c.record(true)} data-act="record-send">Record and send to GM</button>}
            {c.invited && <button className="quiet" onClick={() => { c.decline(); dialog.current?.close(); }}>Decline</button>}
          </div>
        </>}
        {!c.gm && session.saveData && <p>Low bandwidth mode pauses uploads.</p>}
        {!c.gm && !session.saveData && <>
          {c.pending > 0 && <p>Waiting for GM confirmation · {c.pending} clips</p>}
          {(c.pending > 0 || c.uploading) && <button onClick={() => c.pauseUpload()}>Stop uploads</button>}
          {!c.pending && c.unsent.length > 0 && <button onClick={() => c.sendSaved()}>Send all {c.unsent.length} unsent clips from this session to GM</button>}
        </>}
        {c.gm && <section>
          {[...c.responses].map(([id, state]) => <p key={id}>{session.roster.get(id)?.name ?? id} · {state}</p>)}
          {!c.finishing && <button data-act="finish-recording" onClick={() => c.finish()}>Finish recordings and collect last clips</button>}
          <p>Ending the request stops recording and transfers for everyone. Unsent clips stay on each device.</p>
          <button data-act="end-recording" onClick={() => c.end()}>End request for everyone</button>
        </section>}
      </>}
      {c.writing && <p>Saving clips…</p>}
      {open && <Library c={c} />}
    </dialog>
  </>;
}
