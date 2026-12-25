// What stays in this browser only: device choices and the listener's own volume levels
// (PRD §5.10: device IDs mean something on this machine only, and volumes depend on
// this person's speakers). Everything else about a player will live with the game on
// the GM's side (M2).

export interface Prefs {
  cameraHeight?: 360 | 720 | 1080;
  uploadKbps?: number;
  sendLimit?: 'low' | 'balanced' | 'high';
  receiveLimit?: 'low' | 'balanced' | 'high';
  clipRate?: 500 | 950 | 2000;
  /** The name last used in a room without personal links. */
  name: string;
  /** The name used with each personal or guest link, keyed by room and link ID. */
  names: Record<string, string>;
  /** This person's picture for when the camera is off (a small data URL). */
  avatar?: string;
  micId?: string;
  camId?: string;
  speakerId?: string;
  micOn: boolean;
  camOn: boolean;
  /** Volume per person, 0 to 1, keyed by their stream ID. */
  volumes: Record<string, number>;
  /** Where the faces go while a screen is shared, or "speaker" (N6). Absent: auto. */
  layout?: 'auto' | 'side' | 'top' | 'grid' | 'speaker';
  /** Absent: follow the computer's own setting. */
  theme?: 'system' | 'dark' | 'light';
  /** This person's own accent colour, "#rrggbb" (N7). Absent: the theme's own. The GM's theme overrides it. */
  accent?: string;
  /**
   * This person's own background (2026-12-19), per base theme, because a tint made for
   * dark would not fit light: a ready tint's id ("blue") or "#rrggbb". Absent: the theme's own.
   */
  background?: { dark?: string; light?: string };
  /** The interface font (2026-12-19): one of FONTS in ui/theme.ts. Absent: the theme's own. Stays the person's while the GM sets a theme. */
  font?: string;
  /** The browser's noise suppression, echo cancelling and automatic volume. Absent: on. */
  cleanup?: boolean;
  /** Size of the whole interface, 0.8 to 1.5. Absent: 1. */
  scale?: number;
  /** Microphone sensitivity set by hand: sound below this level (0 to 1 on the level bar) is not sent. Absent: auto. */
  gate?: number;
  /** The music (N12) as this person hears it, 0 to 1. Absent: 0.7, under the voices. */
  musicVolume?: number;
  /** "Mute for me": this device plays no music. Absent: plays. */
  musicMuted?: boolean;
  /** GM: the input last used as the music source (a device ID of this machine). */
  musicId?: string;
  /** GM: the level sent to everyone, 0 to 1. Absent: 1. */
  musicLevel?: number;
  /** 📁 Files over the middle of the table ("wide") or in the side panel. Absent: wide. Not on a phone. */
  filesSize?: 'wide' | 'side';
  saveData?: boolean;
}

type Kept = 'browser' | 'tab';
const storage = (kept: Kept) => (kept === 'tab' ? sessionStorage : localStorage);

/** One remembered value, or null. A browser that blocks storage has simply forgotten it. */
export function recall(key: string, kept: Kept = 'browser'): string | null {
  try {
    return storage(kept).getItem(key);
  } catch {
    return null;
  }
}

/** Keeps one value, or forgets it with null. Without storage the choice lasts for this page. */
export function keep(key: string, value: string | null, kept: Kept = 'browser'): void {
  try {
    if (value === null) storage(kept).removeItem(key);
    else storage(kept).setItem(key, value);
  } catch {
    /* private browsing, blocked or full storage */
  }
}

const KEY = 'table.prefs.v1';
const defaults: Prefs = { name: '', names: {}, micOn: true, camOn: true, volumes: {} };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaults };
    return { ...defaults, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    // If preferences cannot be read, an automatic join cannot assume that
    // the user consented to sending an unprocessed camera.
    return { ...defaults, camOn: false };
  }
}

export function savePrefs(change: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private browsing or full storage: the settings just do not persist */
  }
  return next;
}

/**
 * Remember a name and picture changed during the game, in the same place the join
 * screen reads them from: a shared (guest) link keeps them for this tab only, a personal
 * link keeps the name per link, and the picture is this browser's.
 */
export function saveIdentity(link: { room: string; id?: string; guest?: string }, name: string, avatar: string | undefined): void {
  if (link.guest) {
    try {
      sessionStorage.setItem(`table.guest.${link.room}.${link.guest}`, JSON.stringify({ name, avatar }));
    } catch { /* not kept, that is all */ }
    return;
  }
  const linkId = link.id;
  savePrefs({
    ...(linkId ? { names: { ...loadPrefs().names, [`${link.room}:${linkId}`]: name } } : { name }),
    avatar,
  });
}
