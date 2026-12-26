import { useEffect, useState } from 'react';
import { damagedLink, parseLink, randomId, type JoinLink } from '../protocol/link';
import { keep, recall } from '../state/prefs';
import { GmApp } from './GmApp';
import { JoinScreen, type JoinResult } from './JoinScreen';
import { Recorder } from './Recorder';
import { Table, type LeftReason } from './Table';

type Screen =
  | { at: 'join' }
  | { at: 'table'; joined: JoinResult }
  | { at: 'left'; reason: LeftReason };

/** For a browser that blocks storage: the ID still has to stay the same between renders. */
const tabIds = new Map<string, string>();

/** This tab's stream ID: fixed by a personal link, else random and kept across reloads. */
function tabId(link: JoinLink): string {
  if (link.id) return link.id;
  const key = `table.id.${link.room}.${link.guest ?? ''}`;
  const id = tabIds.get(key) ?? recall(key, 'tab') ?? (link.guest ? `g_${link.guest}_` : 'u') + randomId(9);
  if (!tabIds.has(key)) keep(key, id, 'tab');
  tabIds.set(key, id);
  return id;
}

const goodbye: Record<LeftReason, { title: string; text: string; again: boolean }> = {
  left: { title: 'You left the table', text: 'You can close this tab, or come back in.', again: true },
  ended: { title: 'The session has ended', text: 'You can use your link again for the next session.', again: false },
  removed: { title: 'The GM disconnected you', text: 'You can use the same link to return.', again: true },
  declined: { title: 'The GM declined your request', text: 'You can ask to join again later.', again: true },
  denied: { title: 'This link does not work any more', text: 'The GM made a new link, or this one was revoked. Ask your GM for the current link.', again: false },
};

export function App() {
  const [link, setLink] = useState(() => parseLink(location.hash));
  const [screen, setScreen] = useState<Screen>({ at: 'join' });

  useEffect(() => {
    const onHash = () => {
      setLink(parseLink(location.hash));
      setScreen({ at: 'join' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = link?.game ? `${link.game} · TTRPG.Ninja` : 'TTRPG.Ninja';
  }, [link?.game]);

  if (!link && damagedLink(location.hash)) {
    return (
      <div className="center">
        <div className="card narrow" data-left="damaged">
          <h1>This invitation is incomplete</h1>
          <p className="dim">Part of the link is missing or changed. Copy the whole link again, or ask your GM to send it once more.</p>
        </div>
      </div>
    );
  }
  // A link without a room is the GM's side: games and their settings.
  if (!link) return <GmApp />;

  // A recording link (OBS): no join screen and no goodbye screens, it looks after itself.
  if (link.rec) return <Recorder key={location.hash} link={link} id={tabId(link)} rec={link.rec} />;

  if (screen.at === 'left') {
    const g = goodbye[screen.reason];
    return (
      <div className="center">
        <div className="card narrow" data-left={screen.reason}>
          <h1>{g.title}</h1>
          <p className="dim">{g.text}</p>
          {g.again && <button className="primary" onClick={() => setScreen({ at: 'join' })}>Join again</button>}
        </div>
      </div>
    );
  }
  if (screen.at === 'join') {
    // The key rebuilds the screen when the link is edited in the address bar, so nothing
    // typed or read from the old link (password, name) is carried over to the new one.
    return <JoinScreen key={location.hash} link={link} onJoin={(joined) => setScreen({ at: 'table', joined })} />;
  }
  return (
    <Table
      key={location.hash}
      link={link}
      id={tabId(link)}
      joined={screen.joined}
      onLeft={(reason) => setScreen({ at: 'left', reason })}
    />
  );
}
