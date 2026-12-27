/**
 * Computer-keyboard transport and drum-pad triggers.
 * Pad keys follow xAmplR’s 4×4 map, flattened onto sequencer rows.
 */

import { fromEvent } from 'rxjs';
import { dispatch } from 'iblokz-state';
import { drumsRowCount, toggleDrumsRecording } from '../state/drums';
import { sessionTogglePlay } from '../state/transport';
import { resume } from './audio';
import { runDrumHit } from './drum-hit';

/** xAmplR pad keys, row-major: 7 8 9 0 / u i o p / j k l ; / m , . / */
export const PAD_KEYS = [
  '7',
  '8',
  '9',
  '0',
  'u',
  'i',
  'o',
  'p',
  'j',
  'k',
  'l',
  ';',
  'm',
  ',',
  '.',
  '/',
];

export const padKeyForRow = (row) => PAD_KEYS[row] ?? null;

const padIndexForKey = (key) => PAD_KEYS.indexOf(key);

const isTypingTarget = (el) => {
  if (!el || el === document.body || el === document.documentElement) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag !== 'input') return false;
  return el.type !== 'range';
};

const modalOpen = (state) => !!(state.ui?.saveDialog || state.ui?.xamplrImportDialog);

const normalizeKey = (ev) => {
  if (ev.key === ' ' || ev.code === 'Space') return ' ';
  return ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
};

let onStop = () => {};

export const stop = () => onStop();

export const start = ({ state$ }) => {
  stop();

  const sub = fromEvent(document, 'keydown').subscribe((ev) => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isTypingTarget(ev.target)) return;

    const state = state$.getValue();
    if (modalOpen(state)) return;

    const key = normalizeKey(ev);

    if (key === ' ') {
      ev.preventDefault();
      resume().then(() => sessionTogglePlay());
      return;
    }

    if (key === 'r') {
      ev.preventDefault();
      dispatch(toggleDrumsRecording);
      return;
    }

    const row = padIndexForKey(key);
    if (row < 0 || row >= drumsRowCount(state)) return;
    ev.preventDefault();
    runDrumHit(state, row);
  });

  onStop = () => {
    sub.unsubscribe();
    onStop = () => {};
  };
};

export default { start, stop, PAD_KEYS, padKeyForRow };
