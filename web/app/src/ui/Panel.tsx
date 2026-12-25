// The side panel's width, shared by the chat and the settings: one panel, one width,
// dragged at the same edge (the GM's consistency rule, OPEN-QUESTIONS 61).

import { useState, type ReactNode } from 'react';
import { keep, recall } from '../state/prefs';

export const MIN_WIDTH = 260;
const USUAL = 330;
const KEY = 'table.chat.width';
const saved = () => {
  const n = Number(recall(KEY));
  return n >= MIN_WIDTH ? n : USUAL;
};

/** The width, and the edge to drag. "act" names the edge for automated checks. */
export function usePanelWidth(act: string): { width: number; handle: ReactNode } {
  const [width, setWidth] = useState(saved);
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = e.clientX;
    const was = width;
    let now = was;
    const move = (ev: PointerEvent) => {
      // With the interface size changed, a pointer pixel is not a layout pixel.
      const zoom = Number(document.documentElement.style.getPropertyValue('zoom')) || 1;
      now = Math.round(Math.max(MIN_WIDTH, Math.min((window.innerWidth / zoom) * 0.6, was + (from - ev.clientX) / zoom)));
      setWidth(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('resizing');
      keep(KEY, String(now));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.classList.add('resizing');
  };
  const handle = (
    <div
      className="chat-resize"
      data-act={act}
      title="Drag to resize · double-click for the usual width"
      onPointerDown={start}
      onDoubleClick={() => { setWidth(USUAL); keep(KEY, null); }}
    />
  );
  return { width, handle };
}
