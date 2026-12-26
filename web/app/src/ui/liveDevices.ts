// The GM's open table hands its device settings and the ways to change them to the Game
// settings sheet, which shows the same rows as the settings panel at the table. Why this
// and not a second copy of the logic: switching a microphone in a running call means
// replacing a track in the call, and only the table can do that. Without an open table
// the sheet changes the browser-kept settings itself, and the table reads them at start.

import { useSyncExternalStore } from 'react';
import type { LayoutPref } from './layout';
import type { DeviceProps } from './Pickers';
import type { FontId, ThemePref } from './theme';

export interface LiveDevices extends Omit<DeviceProps, 'onMicOpened' | 'soundNote'> {
  layout: LayoutPref;
  onLayout: (l: LayoutPref) => void;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  scale: number;
  onScale: (s: number) => void;
  accent?: string;
  onAccent: (a: string | undefined) => void;
  /** The own background for the base shown now (a ready tint's id or "#rrggbb"). */
  background?: string;
  onBackground: (v: string | undefined) => void;
  font: FontId;
  onFont: (f: FontId) => void;
  onResetLook: () => void;
}

let live: LiveDevices | null = null;
// Keep the values as rendered. Session properties can change in place.
let lastShown = shown(null);
let version = 0;
const listeners = new Set<() => void>();

/** Everything but the functions: a change here means the sheet must draw again. */
function shown(d: LiveDevices | null): unknown[] {
  if (!d) return [null];
  return [d.devices, d.micId, d.camId, d.hasMic, d.hasCam, d.micTrack, d.camTrack, d.liveCamera, d.cameraBackground, d.cameraFiles, d.cameraFiles?.reachable, !!d.onCameraBackground, d.micOn, d.cleanup, d.gate, d.speakerId, d.layout, d.theme, d.scale, d.accent, d.background, d.font];
}

/** Called by the GM's table after every render, and with null when it closes. */
export function setLiveDevices(next: LiveDevices | null): void {
  const a = lastShown;
  const b = shown(next);
  live = next;
  if (a.length === b.length && a.every((v, i) => v === b[i])) return;
  lastShown = b;
  version++;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

/** Draws again when the table's device settings change. Read them with the function it returns, at the time of use. */
export function useLiveDevices(): () => LiveDevices | null {
  useSyncExternalStore(subscribe, () => version);
  return () => live;
}
