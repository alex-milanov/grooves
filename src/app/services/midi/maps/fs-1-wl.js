/** BOSS FS-1-WL momentary CC map for the Loops workspace. */

export const id = 'fs-1-wl';
export const label = 'FS-1-WL';

export const legend = [
  'Left CC 80: tap next slot · hold new slot',
  'Center CC 81: tap play/rec/overdub · hold clear slot',
  'Right CC 82: tap stop slot · hold clear all',
];

export const HOLD_MS = 600;

/** `${channel}:${cc}` → tap / hold commands. Fire tap on release, hold after HOLD_MS. */
export const buttons = {
  '1:80': {
    tap: { type: 'loops.nextSlot' },
    hold: { type: 'loops.addSlot' },
  },
  '1:81': {
    tap: { type: 'loops.playRecSelected' },
    hold: { type: 'loops.clearSelected' },
  },
  '1:82': {
    tap: { type: 'loops.stopSelected' },
    hold: { type: 'loops.clearAll' },
  },
};

export const notes = {};
export const dblNotes = {};
export const controllers = {};
export const dawControllers = {};

export default {
  id,
  label,
  legend,
  HOLD_MS,
  buttons,
  notes,
  dblNotes,
  controllers,
  dawControllers,
};
