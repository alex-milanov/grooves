/** Bounce length helpers — suggested measures and rendered duration. */

import { barCount } from '../state/sequencer-measures';
import { getLoopsTrack, slotHasContent } from '../state/loops';
import { barSeconds } from './transport-clock';

export const BOUNCE_MEASURES_MIN = 4;
export const BOUNCE_FORMATS = [
  { id: 'wav', label: 'WAV (.wav)', ext: 'wav', mime: 'audio/wav' },
  { id: 'ogg', label: 'OGG (.ogg)', ext: 'ogg', mime: 'audio/ogg' },
  { id: 'aiff', label: 'AIFF (.aiff)', ext: 'aiff', mime: 'audio/aiff' },
];

export const bounceFormat = (id) => BOUNCE_FORMATS.find((f) => f.id === id) ?? BOUNCE_FORMATS[0];

/** Whole bars a slot occupies at the current session tempo. */
export const slotMeasureLength = (slot, transport) => {
  const duration = Number(slot?.duration) || 0;
  const bar = barSeconds(transport);
  if (duration <= 0 || bar <= 0) return 0;
  return Math.max(1, Math.round(duration / bar));
};

export const longestLoopMeasures = (state) => {
  const slots = getLoopsTrack(state)?.loop?.slots ?? [];
  return slots.reduce((max, slot) => {
    if (!slotHasContent(slot)) return max;
    return Math.max(max, slotMeasureLength(slot, state.transport));
  }, 0);
};

/**
 * Suggested bounce length: at least 4 measures, or the longer of the
 * sequencer pattern and the longest filled loop.
 */
export const suggestedBounceMeasures = (state) =>
  Math.max(BOUNCE_MEASURES_MIN, barCount(state), longestLoopMeasures(state));

export const clampBounceMeasures = (value, state) => {
  const n = Math.round(Number(value));
  const max = Math.max(64, suggestedBounceMeasures(state));
  if (!Number.isFinite(n)) return suggestedBounceMeasures(state);
  return Math.min(max, Math.max(1, n));
};

export const bounceDurationSeconds = (state, measures) =>
  clampBounceMeasures(measures, state) * barSeconds(state.transport);

export const formatBounceDuration = (seconds) => {
  const s = Math.max(0, Number(seconds) || 0);
  const whole = Math.floor(s);
  const m = Math.floor(whole / 60);
  const rem = whole % 60;
  const frac = s - whole;
  const sec = frac > 0.05 ? (rem + frac).toFixed(1) : String(rem);
  return m > 0 ? `${m}:${String(rem).padStart(2, '0')}` : `${sec}s`;
};
