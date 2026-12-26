import { FileProblem, errorText } from '../state/files';
import { download } from './download';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CHAT_PAGE_SIZE, MAX_FILE_BYTES, MAX_TEXT, parseInput, sizeText, type ChatItem } from '../state/chat';
import type { MediaState, Session } from '../state/session';
import { TrashIcon } from './icons';
import { splitLinks } from './links';
import { usePanelWidth } from './Panel';
import { chooseFile, isPicture, preparePicture } from './picture';

export type DraftRecovery = Pick<ReturnType<typeof useChatDraft>, 'text' | 'comment' | 'pasted'>;

interface Props {
  session: Session;
  /** This page's stream ID. */
  me: string;
  /** Spectators have their own two audiences in the same chat. */
  watch: boolean;
  recovery?: { current: DraftRecovery | null };
}

/** What "/" offers. Shown as soon as the person types a slash (GM, 2026-12-17: "I don't see any suggestions"). */
const COMMANDS = (isGm: boolean) => [
  { cmd: '/r', example: '/r 2d6+1', what: 'Roll for everyone' },
  { cmd: '/br', example: '/br d20', what: isGm ? 'Secret roll: the others see only that you rolled' : 'Blind roll: only the GM sees the result' },
];
const DICE_HELP = [
  ['2d6+1', 'two six-sided dice plus 1'],
  ['d20', 'one twenty-sided die'],
  ['4d6kh3', 'keep the highest 3'],
  ['2d20kl1', 'keep the lowest (disadvantage)'],
  ['3d6!', 'exploding dice'],
  ['4dF', 'Fudge dice'],
];
/** One row of a suggestion list: what it shows and what it puts into the input. */
interface Offer { code: string; what: string; insert: string }

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * Text with web addresses made clickable (N4), as React elements: nothing in a message is
 * read as HTML. "nofollow" and "noreferrer": the page that opens learns nothing about the table.
 */
function withLinks(text: string): ReactNode[] {
  return splitLinks(text).map((part, i) =>
    part.href ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow" data-chat-link>{part.text}</a> : <Fragment key={i}>{part.text}</Fragment>);
}

const MAX_MB = `${MAX_FILE_BYTES / 1_000_000} MB`;

function useChatDraft() {
  const [text, setText] = useState('');
  const [recipient, setRecipient] = useState<{ id: string; name: string }>();
  const [pasted, setPasted] = useState<File | null>(null);
  const [comment, setComment] = useState('');
  const [includeGm, include] = useState(false);
  const [busy, setBusy] = useState(false);
  return { busy, setBusy, text, setText, recipient, setRecipient, pasted, setPasted, comment, setComment, includeGm, include };
}

/** A phone's full-screen chat would cover a warning above the table. */
export function ChatDeliveryNotice({ session, inPanel = false }: { session: Session; inPanel?: boolean }) {
  const delayed = session.delayedHistory;
  if (!delayed.size && !session.unconfirmedChat) return null;
  return (
    <div className={inPanel ? 'chat-notice small' : 'banner'} role="status">
      {delayed.size > 0 && <div>Chat delivery is delayed for {[...delayed.values()].join(', ')}. Retrying automatically.</div>}
      {session.unconfirmedChat && (
        <div data-chat-unconfirmed>
          {session.unconfirmedChat}{' '}
          <button type="button" className="quiet" onClick={() => session.dismissChatWarning()}>Dismiss</button>
        </div>
      )}
    </div>
  );
}

/** Keep only the draft mounted while another panel is open. It dies with the table. */
export function Chat({ open, ...props }: Props & { open: boolean }) {
  const draft = useChatDraft();
  const recovery = props.recovery;
  useLayoutEffect(() => {
    if (recovery) recovery.current = { text: draft.text, comment: draft.comment, pasted: draft.pasted };
  }, [recovery, draft.text, draft.comment, draft.pasted]);
  return open ? <ChatPanel {...props} draft={draft} /> : null;
}

function ChatPanel({ session, draft, me, watch }: Props & { draft: ReturnType<typeof useChatDraft> }) {
  const history = session.chatView();
  const [logDetails, setLogDetails] = useState(false);
  const [windowSize, setWindowSize] = useState(CHAT_PAGE_SIZE);
  const items = history.slice(-windowSize);
  const previousHeight = useRef<number | null>(null);
  const people = session.chatPeople();
  const audience = { id: '@spectators', name: 'Spectators' };
  const commenting = watch || (session.isGm && draft.recipient?.id === audience.id);
  const { text, setText, recipient, setRecipient, pasted, setPasted } = draft;
  const to = recipient?.id ?? '';
  const disconnected = !!recipient && !people.some(p => p.id === to);
  const [note, setNote] = useState<string>();
  const [pick, setPick] = useState(0);
  // The left edge can be dragged to make the panel wider or narrower; the width is kept per browser.
  const { width, handle } = usePanelWidth('chat-resize');
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const isGm = session.isGm;
  const gmId = session.gmId;

  // Follow new messages, unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (previousHeight.current !== null) {
      el.scrollTop += el.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (atEnd.current) el.scrollTop = el.scrollHeight;
  }, [history.length, windowSize]);

  const send = () => {
    if (busy) return;
    if (pasted && !rolling) return void sendAttachment(pasted);
    const draft = parseInput(text);
    if (draft.kind === 'empty') return;
    if (draft.kind === 'help') return setNote(draft.text);
    if (disconnected && draft.kind === 'text') return;
    if (!session.say(draft, to || undefined)) return setNote(notSent());
    setNote(undefined);
    setText('');
    atEnd.current = true;
  };

  const can = session.canSay;
  const atTable = session.phase === 'in';
  const notSent = () => (session.canSay ? 'Not sent. Check the recipient and connection and try again.' : !atTable ? 'Not sent: the GM is not connected right now.'
    : session.gmQuiet ? 'Not sent: the GM\'s page is reconnecting, try in a moment.'
    : session.gmPresent ? 'Not sent: the GM\'s page is letting you in again, try in a moment.'
    : 'Not sent: the chat is paused until the GM is back.');
  const blind = /^\/br(\s|$)/i.test(text.trimStart());
  const rolling = /^\/(r|roll|br)(\s|$)/i.test(text.trimStart());

  // Typing "/" (or pressing the "/" button) lists the commands; once a roll command is
  // there, the dice examples. Both lists work the same way (GM, 2026-12-17: "not
  // intuitive otherwise"): arrows move, Enter, Tab or a click takes the row.
  const word = /^\/\S*$/.test(text) ? text.toLowerCase() : null;
  const rollCmd = /^\/(r|roll|br)\s+$/i.exec(text)?.[1].toLowerCase();
  const offers: Offer[] = word !== null
    ? COMMANDS(isGm).filter((c) => c.cmd.startsWith(word) || word === '/').map((c) => ({ code: c.example, what: c.what, insert: c.cmd + ' ' }))
    // Only until the first die is typed, so the list does not sit over the chat while writing.
    : rollCmd ? DICE_HELP.map(([d, what]) => ({ code: d, what, insert: `/${rollCmd} ${d}` })) : [];
  const dice = word === null && offers.length > 0;
  // The command list starts on its first row; the dice examples start with none, so
  // that Enter still does what was typed.
  const at = dice ? pick - 1 : Math.min(pick, offers.length - 1);
  const choose = (o: Offer) => {
    setText(o.insert);
    setPick(0);
    input.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (offers.length === 0) return;
    const rows = offers.length + (dice ? 1 : 0);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPick((pick + (e.key === 'ArrowDown' ? 1 : rows - 1)) % rows);
    } else if (e.key === 'Tab' || e.key === 'Enter') {
      const exact = word !== null && offers.some((o) => o.insert.trim() === word);
      if (at < 0 && e.key === 'Enter') return;
      if (e.key === 'Enter' && exact) return;
      e.preventDefault();
      choose(offers[Math.max(0, at)]);
    } else if (e.key === 'Escape') setText('');
  };
  const { busy, setBusy } = draft;
  const [viewing, setViewing] = useState<string | null>(null);
  const canAttach = !commenting && can && session.canAskGm && !busy && !disconnected && !rolling;
  const stage = (file: File | null) => {
    if (!file || busy || pasted) return;
    if (!canAttach) return setNote(rolling ? 'Finish the roll before attaching a file.' : notSent());
    if (!file.size) return setNote(`“${file.name}” is empty.`);
    if (!isPicture(file) && file.size > MAX_FILE_BYTES)
      return setNote(`“${file.name}” is ${sizeText(file.size)}. The limit is ${MAX_MB}.`);
    setNote(undefined);
    setPasted(file);
    input.current?.focus();
  };
  const sendAttachment = async (file: File) => {
    if (!canAttach) return;
    setBusy(true);
    setNote(undefined);
    const caption = text.trim() || undefined;
    try {
      const pic = isPicture(file) ? await preparePicture(file) : undefined;
      const sent = pic
        ? session.sayImage(pic.blob, pic.image, to || undefined, caption)
        : session.sayFile(file, file.name || 'file', to || undefined, caption);
      if (!sent) return setNote(notSent());
      setPasted(null);
      setText('');
      atEnd.current = true;
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (!files.length) return;
    e.preventDefault();
    stage(files.find(f => f.type.startsWith('image/')) ?? files[0]);
  };
  const [dropping, setDropping] = useState(false);
  const drags = useRef(0);
  const hasFiles = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files');
  const onDragEnter = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    drags.current += 1;
    setDropping(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = canAttach ? 'copy' : 'none';
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    drags.current = Math.max(0, drags.current - 1);
    if (drags.current === 0) setDropping(false);
  };
  const onDrop = (e: React.DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    drags.current = 0;
    setDropping(false);
    if (!can) return;
    const files = [...e.dataTransfer.files];
    if (files.length > 1) setNote('One file at a time: only the first was taken.');
    const file = files.find((f) => f.type.startsWith('image/')) ?? files[0];
    if (file) stage(file);
  };
  // A file dropped beside the chat must not make the browser open it and leave the table.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);
  const view = (itemId: string) => {
    session.openMedia(itemId);
    setViewing(itemId);
  };
  const viewed = viewing ? items.find((it) => it.id === viewing) : undefined;

  // A file is fetched from the GM's page on the click, then handed to the browser as a
  // download once all its pieces are here (N4). Never opened or shown. The session keeps
  // track of it, so several can be fetched at once and closing the panel loses none.
  const getFile = (itemId: string) => session.fetchFile(itemId, download);

  /** The "/" button: open the command list, or close it again. */
  const slash = () => {
    setNote(undefined);
    setPick(0);
    setText(text.startsWith('/') ? '' : '/');
    input.current?.focus();
  };
  const [exportError, setExportError] = useState('');
  async function exportLogs() {
    try {
      const file = await session.archive!.export();
      if (!file.size) return setExportError('No saved sessions on this device yet.');
      download(file, 'table-sessions.jsonl');
      setExportError('');
    } catch { setExportError('Cannot read the logs on this device. Check browser storage.'); }
  }
  const logStatus = session.startedAt === null ? 'idle' : session.logSaved ? 'saved' : 'off';
  const toName = people.find((p) => p.id === to)?.name;

  return (
    <aside className="chat" data-chat={history.length} data-dropping={dropping ? '1' : undefined} style={{ width }} onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {handle}
      {dropping && <div className="chat-drop" data-chat-drop>{canAttach ? <>📎 Drop to attach{toName ? ` to ${toName}` : ''}<span className="small">Pictures show in the chat; other files up to {MAX_MB} are sent to download</span></> : 'Files cannot be sent right now'}</div>}
      <div className="chat-head">
        <b>Chat</b>
        {watch ? (
          <span className="dim small">Spectator log {session.logsSpectators ? 'on' : 'off'}</span>
        ) : (
          <button type="button" className="quiet small" data-chat-log={logStatus}
            aria-expanded={logDetails} onClick={() => setLogDetails(!logDetails)}>
            {logStatus === 'idle' ? 'Between sessions · no log' : session.logSaved ? 'Session log on' : 'Session log off'}
            <span aria-hidden>{logDetails ? ' ▴' : ' ▾'}</span>
          </button>
        )}
      </div>
      {logDetails && !watch && (
        <div className="chat-log-details small">
          {session.logSaved
            ? 'The GM and permanent players can save session events, direct messages, rolls and speech timing. The GM also saves chat attachments.'
            : 'No new session events are being saved.'}
          {session.archive && <button className="quiet small" data-act="logs-export" title="All sessions saved for this seat in this browser" onClick={() => void exportLogs()}>Export logs</button>}
        </div>
      )}
      {!watch && session.logSaved && !session.canAskGm && <div className="chat-notice small">GM offline. Logs may have gaps.</div>}
      {!!session.archive?.missing && <div className="warn small" role="alert">Local log incomplete. {session.archive.missing} unsaved events. <button onClick={() => session.archive?.retry()}>Retry</button></div>}
      {exportError && <div className="chat-notice small" role="status">{exportError}</div>}
      {/* Private must not silently stop being private (N9): everyone at the table is told. */}
      {!watch && session.showPrivate && session.canAskGm && (
        <div className="chat-notice small" data-chat-gm-reads>
          The GM sees direct messages in live chat.
        </div>
      )}
      {!watch && can && !session.canAskGm && (
        <div className="chat-notice small">Text and public rolls work without the GM. Blind rolls and attachments need the GM.</div>
      )}
      <ChatDeliveryNotice session={session} inPanel />
      <div
        className="chat-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {history.length > items.length && (
          <button type="button" className="quiet" onClick={() => {
            previousHeight.current = list.current?.scrollHeight ?? null;
            setWindowSize(n => n + CHAT_PAGE_SIZE);
          }}>Show earlier messages ({history.length - items.length})</button>
        )}
        {items.length === 0 && <div className="empty-line chat-empty">No messages yet.{!watch && <><br />Try <code>/r 2d6+1</code> to roll dice.</>}</div>}
        {items.map((it) => it.boundary
          ? <div key={it.id} className="chat-boundary small dim" data-session-boundary={it.boundary}>
              {it.boundary === 'start' ? 'Session started' : 'Session ended'} · {new Date(it.at).toLocaleTimeString()}
            </div>
          : <Item key={it.id} it={it} me={me} gmId={gmId}
              onDelete={session.canDelete(it) ? () => session.deleteMessage(it) : undefined}
              onReveal={isGm && it.roll?.blind && session.chat.some(row => row.id === it.id) ? () => session.reveal(it.id) : undefined} onView={() => view(it.id)} media={it.file ? session.mediaOf(it.id) : undefined} onGet={() => getFile(it.id)} />)}
      </div>
      {commenting ? (
        <form className="chat-foot" onSubmit={e => {
          e.preventDefault();
          if (session.comment(draft.comment, draft.includeGm)) { draft.setComment(''); setNote(undefined); }
          else setNote('Not sent. Check the connection and audience.');
        }}>
          <label className="chat-to">To
            {watch ? <select data-chat-to value={draft.includeGm ? 'gm' : 'only'} onChange={e => draft.include(e.target.value === 'gm')}>
              <option value="only">Spectators only</option>
              <option value="gm">Spectators and GM</option>
            </select> : <select data-chat-to value={audience.id} onChange={e => setRecipient(people.find(p => p.id === e.target.value))}>
              <option value="">Everyone</option>
              <option value={audience.id}>Spectators</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>}
          </label>
          <div className="chat-row">
            <input data-chat-input aria-label="Spectator message" value={draft.comment} maxLength={MAX_TEXT}
              placeholder={watch && draft.includeGm ? 'Message to spectators and GM' : 'Message to spectators'} onChange={e => draft.setComment(e.target.value)} />
            <button className="primary" data-act="chat-send" disabled={!session.canComment || !draft.comment.trim()}>Send</button>
          </div>
          <span className="dim small">{!session.canComment ? 'Needs an active session, spectators and a connected GM.'
            : session.logsSpectators ? 'The GM saves all spectator messages in the game log.' : 'Relayed by the GM’s browser.'}</span>
          {note && <div role="status">{note}</div>}
        </form>
      ) : (
        <form className="chat-foot" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {/* A roll never follows "To" (GM, 2026-12-17): say where it goes instead of
              silently ignoring the choice ("otherwise it is not obvious"). */}
          {rolling && (
            <div className={'chat-to ' + (blind ? 'blind' : 'open')} {...(blind ? { 'data-chat-blind': '' } : { 'data-chat-open-roll': '' })}>
              <span className="dim small">To</span>
              <span className="chat-blind">
                {blind && !session.canAskGm ? 'Blind rolls need the GM' : !blind ? '🎲 Everyone sees this roll'
                  : isGm ? 'Secret roll: the others see only that you rolled'
                    : 'Everyone sees that you rolled; only the GM sees the result'}
              </span>
            </div>
          )}
          <label className="chat-to" hidden={rolling}>
            <span className="dim small">To</span>
            <select data-chat-to disabled={busy} value={to} onChange={(e) => setRecipient(e.target.value === audience.id ? audience : people.find(p => p.id === e.target.value))} className={to ? 'private' : ''}>
              <option value="">Everyone</option>
              {isGm && session.watchers() > 0 && <option value={audience.id}>Spectators</option>}
              {disconnected && <option value={to} disabled>{recipient.name} · disconnected</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.away ? " · ☕ Away" : ""}</option>)}
            </select>
          </label>
          {to && !rolling && session.logSaved && (
            <div className="small dim">The GM and permanent players can save direct messages.</div>
          )}
          {disconnected && !rolling && <div role="status" className="chat-note">Wait for {recipient.name} to reconnect or choose another recipient.</div>}
          <div className="chat-row">
            {offers.length > 0 && can && (
              <div className={'chat-offers' + (dice ? ' dice' : '')} {...(dice ? { 'data-chat-dice': '' } : { 'data-chat-offers': '' })} role="listbox">
                {offers.map((o, i) => (
                  <button type="button" key={o.code} role="option" aria-selected={i === at} className={i === at ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(o); }}>
                    <code>{o.code}</code><span>{o.what}</span>
                  </button>
                ))}
                <div className="dim small">
                  ↑ ↓ to choose · Enter or Tab to take it{dice && <> · add and multiply as you like: <code>(2d6+3)*2</code></>}
                </div>
              </div>
            )}
            <button type="button" className={'chat-tool' + (text.startsWith('/') ? ' on' : '')} data-act="chat-slash" disabled={!can || busy} title="Commands: dice rolls" aria-label="Show the commands" onClick={slash}>/</button>
            <button type="button" className="chat-tool" data-act="chat-attach" disabled={!canAttach || !!pasted} title={`Attach a picture or a file (up to ${MAX_MB}). You can also paste or drag one in. Pictures show in the chat; other files are sent to download.`} aria-label="Attach a picture or a file" onClick={() => void chooseFile().then(stage)}>📎</button>
            <input
              ref={input}
              onKeyDown={onKey}
              onPaste={onPaste}
              data-chat-input
              value={text}
              maxLength={MAX_TEXT}
              disabled={!can || busy}
              // Short, so it fits the box; the whole reason is in the tooltip and in the notice above the table.
              title={!can && !session.checking && atTable ? (session.gmQuiet ? "Nothing has been heard from the GM's page for some seconds. Chat and dice go through it, so they wait. It comes back by itself." : session.gmPresent ? "The GM's page is letting you in again." : "Paused until the GM is back: chat and dice go through the GM's computer. It comes back by itself.") : undefined}
              placeholder={session.checking ? 'Checking session…' : !can ? (!atTable ? 'The chat works when the GM is connected' : session.gmQuiet ? 'The GM is reconnecting…' : session.gmPresent ? 'One moment…' : 'Paused: GM is away') : toName && !rolling ? `Direct message to ${toName}` : 'Message…'}
              onChange={(e) => { setText(e.target.value); setNote(undefined); setPick(0); }}
              aria-label="Message"
              autoComplete="off"
            />
            <button className="primary" data-act="chat-send" disabled={busy || (pasted && !rolling ? !canAttach : !can || !text.trim() || (disconnected && !rolling) || (blind && !session.canAskGm))}>Send</button>
          </div>
          {pasted && <div className="chat-paste" data-chat-paste>
            <span className="chat-paste-what" title={pasted.name}>{pasted.name || 'file'}</span>
            <span className="dim">{sizeText(pasted.size)}</span>
            <button type="button" className="quiet" data-act="chat-paste-cancel" disabled={busy}
              onClick={() => { setPasted(null); setNote(undefined); input.current?.focus(); }}>Remove</button>
          </div>}
          {note && <div className="chat-note" role="status" data-chat-note>{note}</div>}
          {busy && <div className="dim small">Sending…</div>}
        </form>
      )}
      {viewed?.image && <Lightbox key={viewed.id} it={viewed} media={session.mediaOf(viewed.id)} onRetry={() => session.openMedia(viewed.id)} onClose={() => { session.doneWith(viewed.id); setViewing(null); }} onKeep={session.files.available ? () => session.keepChatPicture(viewed.id) : undefined} />}
    </aside>
  );
}

/** A chat picture at full size, over the table. A click or Esc closes it. */
function Lightbox({ it, media, onRetry, onClose, onKeep }: { it: ChatItem; media?: { state: string; url?: string }; onRetry: () => void; onClose: () => void; onKeep?: () => Promise<string> }) {
  /** "Save to my files" (N11): what became of it. */
  const [kept, setKept] = useState<string>();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const ready = media?.state === 'ready' && media.url;
  return (
    <div className="overlay lightbox" data-lightbox={media?.state ?? 'loading'} onClick={onClose}>
      <img src={ready ? media.url : it.image!.thumb} className={ready ? '' : 'loading'} alt={`Picture from ${it.name}`} style={{ aspectRatio: `${it.image!.w} / ${it.image!.h}` }} />
      <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <span>{it.name} · {time(it.at)}</span>
        {!ready && media?.state !== 'failed' && media?.state !== 'gone' && <span className="dim">Loading the full picture…</span>}
        {media?.state === 'gone' && <span data-media-gone>This picture is no longer available.</span>}
        {media?.state === 'failed' && <span>The picture could not be fetched. <button className="quiet" onClick={onRetry}>Try again</button></span>}
        {ready && <a className="quiet" href={media.url} download={it.image!.file ?? 'picture'}>Save</a>}
        {ready && onKeep && (kept
          ? <span data-lightbox-kept>{kept}</span>
          : <button className="quiet" data-act="lightbox-keep" title="Keep it in your 📁 Files" onClick={() => { setKept('Saving…'); onKeep().then((name) => setKept(`Saved to your files as “${name}”`), (e: unknown) => setKept(e instanceof FileProblem ? errorText(e.code) : e instanceof Error ? e.message : 'Could not save it to your files.')); }}>📁 Save to my files</button>)}
        <button className="quiet" data-act="lightbox-close" onClick={onClose}>Close ✕</button>
      </div>
    </div>
  );
}

function DeleteAction({ remove }: {remove: () => boolean}) {
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!confirm) return (
    <button type="button" className="quiet delete-action" aria-label="Delete my message" title="Delete my message" onClick={() => setConfirm(true)}>
      <TrashIcon size={16} />
    </button>
  );
  return <div className="delete-confirm">
    <span>{failed ? 'Could not reach the GM. Try again.' : 'Delete from chat? Saved logs and downloads will remain.'}</span>
    <button type="button" className="quiet" onClick={()=>setConfirm(false)}>Cancel</button>
    <button type="button" className="quiet danger" onClick={()=>{ if (remove()) setConfirm(false); else setFailed(true); }}>Delete</button>
  </div>;
}

function Item({ it, me, gmId, onDelete, onReveal, onView, media, onGet }: { it: ChatItem; onDelete?: () => boolean; me: string; gmId?: string; onReveal?: () => void; onView?: () => void; media?: MediaState; onGet?: () => void }) {
  if (it.error) return <div className="chat-item error" data-chat-item="error">{it.text}</div>;
  const mine = it.from === me;
  const who = mine ? 'You' : it.name;
  // Neither sender nor addressee: the GM reading a message between two players (N9).
  const overheard = !!it.to && !mine && it.to !== me;
  const lock = it.to ? (
    <span
      className="chat-private"
      data-private={overheard ? 'overheard' : undefined}
      title={overheard || it.gmSees ? 'Direct message visible to the GM in live chat' : 'Direct message. The session log can also contain this message.'}
    >
      {overheard ? `Direct: ${it.name} → ${it.toName ?? '?'}` : mine ? `to ${it.toName ?? '?'}` : 'to you'}{!overheard && it.gmSees ? ' · visible to GM' : ''}
    </span>
  ) : null;
  const head = (
    <div className="chat-meta">
      <b>{who}</b>{lock}<span className="grow" />
      {onDelete && <DeleteAction remove={onDelete} />}
      <span className="faint">{time(it.at)}</span>
    </div>
  );
  if (it.deleted) return <div className={'chat-item' + (it.to ? ' private' : '')} data-chat-item="deleted">
    {head}<em className="small dim">Message deleted</em>
  </div>;
  if (it.image) {
    return (
      <div className={'chat-item' + (it.to ? ' private' : '')} data-chat-item="image" data-from={it.name}>
        {head}
        {it.text && <div className="chat-text">{withLinks(it.text)}</div>}
        <button type="button" className="chat-img" data-act="chat-img" title="Open full size" onClick={onView}>
          <img src={it.image.thumb} alt={`Picture from ${it.name}`} style={{ aspectRatio: `${it.image.w} / ${it.image.h}` }} />
        </button>
      </div>
    );
  }
  if (it.file) {
    // Only ever downloaded (N4): the page never shows or opens a file somebody sent.
    const state = media?.state;
    return (
      <div className={'chat-item' + (it.to ? ' private' : '')} data-chat-item="file" data-from={it.name}>
        {head}
        {it.text && <div className="chat-text">{withLinks(it.text)}</div>}
        <div className="chat-file" data-media={state}>
          <span className="chat-file-name" title={it.file.name}>📄 {it.file.name}</span>
          <span className="dim small chat-file-size">· {sizeText(it.file.bytes)}</span>
          <span className="grow" />
          {state === 'gone'
            ? <span className="dim small" data-media-gone>No longer available</span>
            : state === 'loading'
              ? <span className="dim small">Fetching…</span>
              : <button type="button" className="quiet" data-act="chat-file" title="Download this file. It is not opened here: open it yourself only if you trust it." onClick={onGet}>{state === 'failed' ? 'Try again' : 'Download'}</button>}
        </div>
        {state === 'failed' && <div className="small dim">The file could not be fetched.</div>}
      </div>
    );
  }
  const roll = it.roll;
  if (!roll) {
    return (
      <div className={'chat-item' + (it.to ? ' private' : '')} data-chat-item="text" data-from={it.name}>
        {head}
        {it.spectators && <div className="chat-private">👁 {it.spectators === 'gm' ? 'Spectators and GM' : 'Spectators only'}</div>}
        <div className="chat-text">{withLinks(it.text ?? '')}</div>
      </div>
    );
  }
  const hidden = roll.blind && !roll.revealed && roll.total === undefined;
  if (hidden) {
    const secret = it.from === gmId;
    return (
      <div className="chat-item roll blind" data-chat-item="blind" data-from={it.name}>
        {head}
        <div className="chat-text dim">
          🎲 {secret ? 'rolled in secret' : <>made a blind roll{roll.expr ? <> · <code>{roll.expr}</code></> : null}</>}
          <div className="small">{mine ? 'Only the GM sees the result.' : 'The result is hidden.'}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={'chat-item roll' + (it.to ? ' private' : '')} data-chat-item="roll" data-from={it.name} data-total={roll.total}>
      {head}
      <div className="roll-line">
        <span className="roll-expr">🎲 <code>{roll.expr}</code></span>
        <span className="roll-detail">{roll.detail}</span>
        <span className="roll-total">{roll.total}</span>
      </div>
      {roll.blind && (
        <div className="small dim roll-blind">
          {roll.revealed ? 'Was hidden; the GM revealed it.' : <>Hidden: only you see the result. {onReveal && <button type="button" className="quiet" data-act="reveal" onClick={onReveal}>Reveal to everyone</button>}</>}
        </div>
      )}
    </div>
  );
}
