import { useEffect, useState } from 'react';
import { loadPrefs, savePrefs } from '../state/prefs';
import type { Session } from '../state/session';
import type { CallMedia } from './useCallMedia';
import { applyTheme, baseFor, clampScale, enforceTheme, fontOf, ownBackground, type ThemePref } from './theme';
import { setLiveDevices, type LiveDevices } from './liveDevices';
import type { LayoutPref } from './layout';

/** The settings rail and the GM sheet always control the same live devices. */
export function useTableSettings(session: Session, media: CallMedia) {
  const { devices, currentMic, currentCam, hasMic, hasCam, switchDevice, micTrack, camTrack,
    micOn, cleanup, changeCleanup, gate, changeGate, speakerId, setSpeakerId } = media;
  const [layout, setLayout] = useState<LayoutPref>(() => loadPrefs().layout ?? 'auto');
  const [theme, setTheme] = useState<ThemePref>(() => loadPrefs().theme ?? 'system');
  const [scale, setScale] = useState(() => clampScale(loadPrefs().scale ?? 1));

  useEffect(() => () => enforceTheme(undefined), []);
  // The GM set one theme for everyone at this table.
  const enforced = session.enforcedTheme;
  const custom = session.customTheme;
  const customKey = custom ? `${custom.accent}${custom.tint}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => enforceTheme(enforced, custom), [enforced, customKey]);
  const [accent, setAccent] = useState(() => loadPrefs().accent);
  // The person's own background, kept per base, and font (2026-12-19).
  const [background, setBackground] = useState(() => loadPrefs().background);
  const [font, setFont] = useState(() => fontOf(loadPrefs().font));

  // The device settings and the ways to change them: for the settings panel here, and for
  // the GM's Game settings sheet, which shows the same rows (ui/liveDevices.ts).
  const deviceSide: LiveDevices = {
    devices,
    micId: currentMic,
    camId: currentCam,
    hasMic,
    hasCam,
    onDevice: (kind, deviceId) => void switchDevice(kind, deviceId),
    micTrack,
    camTrack,
    liveCamera: media.camOn ? media.stream.getVideoTracks().find(track => track.enabled && track.readyState === 'live') ?? null : null,
    cameraBackground: media.cameraBackground,
    cameraFiles: session.files.available ? session.files : undefined,
    onPictureError: media.setError,
    onCameraBackground: session.saveData || media.switchingData ? undefined : media.changeCameraBackground,
    micOn,
    cleanup,
    onCleanup: (on) => void changeCleanup(on),
    gate,
    onGate: changeGate,
    speakerId,
    onSpeaker: (deviceId) => { setSpeakerId(deviceId); savePrefs({ speakerId: deviceId }); },
    layout,
    onLayout: (l) => { setLayout(l); savePrefs({ layout: l }); },
    theme,
    onTheme: (t) => { setTheme(t); savePrefs({ theme: t }); applyTheme(); },
    scale,
    onScale: (v) => { const next = clampScale(v); setScale(next); savePrefs({ scale: next }); applyTheme(); },
    accent,
    onAccent: (a) => { setAccent(a); savePrefs({ accent: a }); applyTheme(); },
    background: ownBackground(background, baseFor(theme)),
    onBackground: (v) => { const next = { ...loadPrefs().background, [baseFor(theme)]: v }; setBackground(next); savePrefs({ background: next }); applyTheme(); },
    font,
    onFont: (f) => { setFont(f); savePrefs({ font: f === 'default' ? undefined : f }); applyTheme(); },
    // Under the GM's theme only the font is the person's to put back (the rows of the others are greyed).
    onResetLook: () => {
      setFont('default');
      if (enforced) savePrefs({ font: undefined });
      else { setAccent(undefined); setBackground(undefined); savePrefs({ font: undefined, accent: undefined, background: undefined }); }
      applyTheme();
    },
  };
  const isGmTable = session.isGm;
  useEffect(() => {
    if (isGmTable) setLiveDevices(deviceSide);
  });
  useEffect(() => () => { if (isGmTable) setLiveDevices(null); }, [isGmTable]);
  return deviceSide;
}
