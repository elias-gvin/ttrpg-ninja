import { useEffect, useState } from 'react';
import { relayConfig } from '../rtc/relay';
import { PRIORITIES, UPLOAD_CHOICES, upload } from '../rtc/bandwidth';
import { Diagnostics, type Sample } from '../rtc/diagnostics';
import { features } from '../config';
import { loadPrefs, savePrefs, type Prefs } from '../state/prefs';
import type { Session } from '../state/session';

// The GM's table panel can stay mounted while the same device settings are edited on the sheet.
const mediaChanges = new EventTarget();
function useMediaPrefs() {
  const [prefs, set] = useState(loadPrefs);
  useEffect(() => {
    const refresh = (event: Event) => set((event as CustomEvent<Prefs>).detail);
    mediaChanges.addEventListener('change', refresh);
    return () => mediaChanges.removeEventListener('change', refresh);
  }, []);
  function save(p: Partial<Prefs>) {
    mediaChanges.dispatchEvent(new CustomEvent('change', { detail: savePrefs(p) }));
  }
  return { prefs, save };
}

export function CameraResolution() {
  const { prefs, save } = useMediaPrefs();
  return <label className="set-row">
    <span className="set-label grow">Camera resolution<small className="dim">Applies when the camera reopens.</small></span>
    <select value={prefs.cameraHeight ?? 720} aria-label="Camera resolution"
      onChange={e => save({cameraHeight:Number(e.target.value) as Prefs['cameraHeight']})}>
      {[360,720,1080].map(h => <option value={h} key={h}>{h}p</option>)}
    </select>
  </label>;
}

export function VideoLimits({ watch }: { watch?: boolean }) {
  const { prefs, save } = useMediaPrefs();
  return <>
    <small>Lower video quality on this device only. Changes apply the next time you join.</small>
    {(['sendLimit','receiveLimit'] as const).map(key => watch && key === 'sendLimit' ? null :
      <label key={key}>{key === 'sendLimit' ? 'Send to each viewer' : 'Receive from each sender'}
        <select value={prefs[key] ?? ''} onChange={e => save({[key]:e.target.value || undefined})}>
          <option value="">No extra limit</option>
          <option value="low">Low</option><option value="balanced">Balanced</option><option value="high">High</option>
        </select>
      </label>)}
    {!watch && features.adaptiveBitrate && <>
      <label>Maximum upload speed
        <select data-set="upload-budget" value={upload(prefs.uploadKbps) ?? ''} onChange={e => save({uploadKbps:Number(e.target.value) || undefined})}>
          <option value="">No limit (default)</option>
          {UPLOAD_CHOICES.map(n => <option key={n} value={n}>{n/1000} Mbps</option>)}
        </select>
      </label>
      <small>One limit for all video you send, including OBS. Leave it off unless your upload struggles.</small>
    </>}
  </>;
}

export function MediaSettings({ session, watch, children }: { session: Session | null; watch?: boolean; children?: React.ReactNode }) {
  const { prefs, save } = useMediaPrefs();
  return <div className="gs-rows media-settings">
    {children}
    {session && <Network session={session} watch={watch} />}
    {!watch && features.browserRecording && <div className="file-options media-options">
      <label>Local video per source
        <select value={prefs.clipRate ?? 950} onChange={e => save({clipRate:Number(e.target.value) as Prefs['clipRate']})}>
          {[500,950,2000].map(n => <option key={n} value={n}>{n} kbps</option>)}
        </select>
      </label>
      <small>Starts with your next local recording. Higher rates need more space and transfer time.</small>
    </div>}
    {session && relayConfig && <RelayControls session={session} />}
  </div>;
}

function RelayControls({session}: {session:Session}) {
  const [, update] = useState(0);
  useEffect(() => session.subscribe(() => update(n=>n+1)), [session]);
  const relay = session.room.relay;
  if (!relayConfig || !relay || !(session.isGm || session.isPermanentPlayer) || session.startedAt === null) return null;
  const target = new URL(session.isGm ? relayConfig.whip : relayConfig.whep);
  const inactive = relay.state === 'direct';
  return <details>
    <summary>Experimental camera relay · {relay.state}</summary>
    <p>{target.host} will handle the GM camera. Voice, chat and files stay direct. Access depends on this server’s policy.</p>
    {relay.issue && <p role="alert">{relay.issue}</p>}
    {!inactive ? <button onClick={() => relay.stop()}>Return to direct video</button>
    : session.saveData ? <p>Turn off Low bandwidth mode to use the relay.</p>
    : !session.canRelay ? <p>Requires a live GM relay and full video.</p>
    : session.isGm && !session.room.outgoing?.getVideoTracks()[0]?.enabled ? <p>Turn on the camera first.</p>
    : <form onSubmit={e => {
      e.preventDefault();
      const token = new FormData(e.currentTarget).get('token');
      e.currentTarget.reset();
      void session.startRelay(String(token || '').trim());
    }}>
      <label>{session.isGm ? 'Publish' : 'View'} token (if required)
        <input type="password" autoComplete="off" name="token" maxLength={4096} />
      </label>
      <button type="submit">{session.isGm ? 'Publish my camera' : 'View GM camera'} via {target.host}</button>
    </form>}
  </details>;
}

function Network({ session, watch }: { session: Session; watch?: boolean }) {
  const [open, expand] = useState(false);
  const [samples, show] = useState<Sample[]>([]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const stats = new Diagnostics();
    const room = session.room;
    async function read() {
      const peers = [...room.peers.values()];
      const groups = await Promise.all(room.connections().map(c => {
        const p = peers.find(p => p.uuid === c.uuid);
        const recorder = p && session.roster.get(p.id)?.rec;
        const label = recorder ? (session.isGm ? 'OBS ' + p.id : 'Recording') : p?.name || 'Table';
        return stats.read(c, label).catch(() => []);
      }));
      if (!active) return;
      show(groups.flat());
      timer = setTimeout(read, 2000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [open, session]);
  const budget = session.room.budget;
  return <details className="file-options media-options" onToggle={e => expand(e.currentTarget.open)}>
    <summary>Connection statistics</summary>
    {budget && !watch && <p>Upload budget · {budget.current} / {budget.limit} kbps · {PRIORITIES.find(p => p.id === session.room.priority)?.label}
      {budget.reduced && ' · Background transfers slowed'}</p>}
    <small>Measured media rates every two seconds. Caps are targets. Lost packets are cumulative. A dash means unavailable.</small>
    {!samples.length && <p>Waiting for active media…</p>}
    {samples.map((s,i) => <p key={i} style={{overflowWrap:'anywhere'}}>
      <b>{s.out ? 'To' : 'From'} {s.peer} · {s.source}</b><br/>
      {s.kbps ?? '–'} kbps {s.cap && ' · cap ' + s.cap + ' kbps'}
      {s.width && <><br/>{s.width}×{s.height} · {s.fps ?? '–'} fps</>}
      <br/>{s.route} · RTT {s.rtt ?? '–'} ms · lost {s.lost ?? '–'}
    </p>)}
  </details>;
}
