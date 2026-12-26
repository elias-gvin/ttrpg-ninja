// "Report a problem" (N8): a line at the bottom of Settings and under the list of Game
// settings. Pressing it opens one form in the middle of the screen, the same for the GM and
// the players (GM, 2026-12-18 12:36: "user should get a proper opened form in the middle of
// the screen"). The form says what goes with the report and where it goes: with an address
// set, Send opens the person's mail program with the letter; without one, nothing is sent
// from here and the main button copies the report instead.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { download } from './download';
import { FEEDBACK_EMAIL, FEEDBACK_URL, screenshotType, mailto, report } from './feedback';

/** What was typed, kept while the page is open, so closing the form by a slip loses nothing. */
let typedSoFar = '';

export function ReportProblem({ role, to = FEEDBACK_EMAIL }: { role: string; to?: string }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    // Back where the person was (the button stays in the page while the form is open).
    opener.current?.focus();
  };
  return (
    <div className="report faint small" data-report>
      <button ref={opener} className="quiet" data-act="report-problem" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Report a problem</button>
      {open && createPortal(<ReportForm role={role} to={to} onClose={close} />, document.body)}
      {/* Credit where the settings end, for the GM and the players alike: the calls are not our work. */}
      <span className="credit" data-credit>Calls run on the <a href="https://github.com/steveseguin/ninjasdk" target="_blank" rel="noopener noreferrer">VDO.Ninja SDK</a></span>
    </div>
  );
}

function Screenshot({ file, name, remove }: { file: File; name: string; remove: () => void }) {
  const [src, show] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    show(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="row">
    <img alt={name} width="80" height="52" style={{ objectFit: 'contain' }} src={src || undefined} />
    <button className="quiet" onClick={() => download(file, name)}>Save {name}</button>
    <button className="quiet" aria-label={'Remove ' + name} onClick={remove}>Remove</button>
  </div>;
}

function ReportForm({ role, to, onClose }: { role: string; to: string; onClose: () => void }) {
  const [shots, setShots] = useState<File[]>([]);
  const [warning, warn] = useState('');
  const add = (files: FileList) => {
    const accepted = Array.from(files).filter(screenshotType).slice(0, 4 - shots.length);
    warn(accepted.length === files.length ? '' : 'Some files were skipped. Use up to four PNG, JPEG or WebP images, 10 MB each.');
    setShots([...shots, ...accepted]);
  };
  const [what, setWhat] = useState(typedSoFar);
  // 'yes' after a copy that worked; 'no' where the browser would not copy: the whole report is then shown selected.
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [sent, setSent] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const whole = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLDivElement>(null);
  // Made when it is used, so the time in it is the time of the report.
  const letter = () => report(role, navigator.userAgent, new Date(), what);
  const asText = () => { const r = letter(); return `Subject: ${r.subject}\n\n${r.body}`; };
  const [shownLetter, setShownLetter] = useState('');

  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { if (copied === 'no') { whole.current?.focus(); whole.current?.select(); } }, [copied]);
  const done = copied === 'yes' || sent;
  const leave = () => {
    // A report that went out (copied or sent) is finished; one only closed is kept for next time.
    typedSoFar = done ? '' : what;
    onClose();
  };

  const copy = () => {
    const text = asText();
    const byHand = () => { setShownLetter(text); setCopied('no'); };
    if (!navigator.clipboard?.writeText) return byHand();
    navigator.clipboard.writeText(text).then(() => setCopied('yes'), byHand);
  };
  const send = () => {
    window.location.href = mailto(to, letter());
    setSent(true);
  };

  return (
    <div className="overlay" data-report-overlay onMouseDown={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <div
        ref={form}
        className="card dialog report-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        data-report-box
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); e.stopPropagation(); add(e.dataTransfer.files); }}
        onPaste={e => {
          if (e.clipboardData.files.length) { e.preventDefault(); e.stopPropagation(); add(e.clipboardData.files); }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); return; }
          // Tab stays inside the form while it is open.
          if (e.key !== 'Tab' || !form.current) return;
          const all = [...form.current.querySelectorAll<HTMLElement>('textarea, button:not([disabled]), a[href], input, summary')];
          const first = all[0];
          const last = all[all.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }}
      >
        <h1 id="report-title">Report a problem</h1>
        <label className="stack" htmlFor="report-what">What happened? What did you expect instead?</label>
        <textarea
          id="report-what"
          ref={box}
          data-report-text
          rows={5}
          value={what}
          placeholder="For example: I pressed Share screen, the players saw a black picture for a minute."
          onChange={(e) => { setWhat(e.target.value); setCopied(null); setSent(false); }}
        />
        <label className="stack small">Paste, drop or choose screenshots ({shots.length}/4)
          <input type="file" multiple accept="image/png,image/jpeg,image/webp" style={{maxWidth:'100%'}}
            onChange={e => { if (e.target.files) add(e.target.files); e.target.value = ''; }} />
        </label>
        {warning && <span role="alert">{warning}</span>}
        {shots.map((file, i) => <Screenshot key={i} file={file} name={'screen-' + (i + 1) + '.' + screenshotType(file)}
          remove={() => { setShots(shots.filter((_, n) => n !== i)); warn(''); }} />)}
        {shots.length > 0 && <small>Check for invitation links and private messages. Attach images manually. Only text is copied or passed to email. Closing clears previews.</small>}
        {FEEDBACK_URL && <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer">Give feedback on {new URL(FEEDBACK_URL).hostname} ↗</a>}
        <div className="small dim" data-report-where>
          {to ? <>Send opens your mail program with a draft for <b>{to}</b>.</>
            : FEEDBACK_URL ? 'Paste your report on the feedback page. Nothing is sent automatically.'
            : 'No address configured. Copy or save your report. Nothing is sent.'}
        </div>
        <details className="small dim">
          <summary>What’s included</summary>
          Your description, app version, browser, time and role ({role}). Screenshots must be attached separately.
        </details>
        {copied === 'yes' && <div className="small set-enforced" role="status" data-report-done>Report copied.</div>}
        {sent && <div className="small set-enforced" data-report-done>Your mail program should open with the letter. If nothing opened, use Copy report instead.</div>}
        {copied === 'no' && (
          <div className="report-byhand">
            <span className="small" data-report-copy-by-hand>The browser would not copy. Select and copy with Ctrl+C:</span>
            <textarea ref={whole} readOnly rows={6} value={shownLetter} data-report-letter onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}
        <div className="row end">
          <button type="button" data-act="report-cancel" onClick={leave}>{done ? 'Close' : 'Cancel'}</button>
          <button type="button" onClick={() => download(new Blob([asText()]), 'report.txt')}>Save text</button>
          <button type="button" className={to ? '' : 'primary'} data-act="report-copy" onClick={copy}>{copied === 'yes' ? 'Copied ✓' : 'Copy report'}</button>
          {to && <button type="button" className="primary" data-act="report-send" onClick={send}>Send</button>}
        </div>
      </div>
    </div>
  );
}
