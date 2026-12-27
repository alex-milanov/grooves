/**
 * Two-finger left/right swipe switches workspaces in strip order.
 * One-finger pans stay free for pads, lists, and horizontal strips.
 */

import { dispatch } from 'iblokz-state';
import {
  setActiveWorkspace,
  WORKSPACE_DRUMS,
  WORKSPACE_LOOPS,
  WORKSPACE_MIXER,
  WORKSPACE_SETTINGS,
} from '../state/ui';

const WORKSPACES = [WORKSPACE_DRUMS, WORKSPACE_LOOPS, WORKSPACE_MIXER, WORKSPACE_SETTINGS];
const SWIPE_MIN_PX = 56;
const AXIS_RATIO = 1.15;

const modalOpen = (state) => !!(state.ui?.saveDialog || state.ui?.xamplrImportDialog);

const midpoint = (touches) => ({
  x: (touches[0].clientX + touches[1].clientX) / 2,
  y: (touches[0].clientY + touches[1].clientY) / 2,
});

const workspaceAfterSwipe = (current, dx) => {
  const i = Math.max(0, WORKSPACES.indexOf(current));
  const next = dx < 0 ? i + 1 : i - 1;
  return WORKSPACES[next] ?? current;
};

let onStop = () => {};

export const stop = () => onStop();

export const start = ({ state$ }) => {
  stop();

  let gesture = null;

  const clear = () => {
    gesture = null;
  };

  const onStart = (ev) => {
    if (ev.touches.length !== 2) {
      if (ev.touches.length > 2) clear();
      return;
    }
    if (modalOpen(state$.getValue())) {
      clear();
      return;
    }
    const mid = midpoint(ev.touches);
    gesture = { x0: mid.x, y0: mid.y, x: mid.x, y: mid.y };
  };

  const onMove = (ev) => {
    if (!gesture || ev.touches.length !== 2) return;
    const mid = midpoint(ev.touches);
    gesture.x = mid.x;
    gesture.y = mid.y;
    const dx = gesture.x - gesture.x0;
    const dy = gesture.y - gesture.y0;
    if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
      ev.preventDefault();
    }
  };

  const onEnd = (ev) => {
    if (!gesture) return;
    if (ev.touches.length >= 2) return;

    const dx = gesture.x - gesture.x0;
    const dy = gesture.y - gesture.y0;
    clear();

    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy) * AXIS_RATIO) return;

    const state = state$.getValue();
    if (modalOpen(state)) return;

    const current = state.ui?.activeWorkspace ?? WORKSPACE_DRUMS;
    const next = workspaceAfterSwipe(current, dx);
    if (next !== current) dispatch(setActiveWorkspace(next));
  };

  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd);
  document.addEventListener('touchcancel', clear);

  onStop = () => {
    document.removeEventListener('touchstart', onStart);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    document.removeEventListener('touchcancel', clear);
    clear();
    onStop = () => {};
  };
};

export default { start, stop };
