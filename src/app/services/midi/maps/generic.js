/** Fallback map: drum rows still fire from `rows[].midi.note`. */

export const id = 'generic';
export const label = 'Generic';

export const legend = [
  'Notes matching a drum row trigger that row',
  'No controller-specific pads, knobs, or transport mapping',
];

export const notes = {};
export const dblNotes = {};
export const controllers = {};
export const dawControllers = {};
export const buttons = {};

export default {
  id,
  label,
  legend,
  notes,
  dblNotes,
  controllers,
  dawControllers,
  buttons,
};
