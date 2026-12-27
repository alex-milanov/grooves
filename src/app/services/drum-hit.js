/**
 * Drum-row hit: preview the assigned sample, and write a step when record is armed.
 */

import { dispatch } from 'iblokz-state';
import { getDrumsRows, isDrumsRecording, rowSample } from '../state/drums';
import { setMeasureStep } from '../state/sequencer-measures';
import { midiVelocityToUnit } from '../util/step-event';
import { DRUMS_TRACK_ID, isTrackScheduling } from '../state/transport';
import { context, play, samples, whenRunning } from './audio';
import { getDrumsRecordTiming } from './sequencer';

const hasRunningGrid = (state) =>
  isTrackScheduling(state, DRUMS_TRACK_ID) && (state.transport?.startTime ?? 0) > 0;

/** Play the row sample through the row mixer, if a buffer is loaded. */
export const previewDrumRow = (state, row, gain = 1) => {
  const assignment = rowSample(getDrumsRows(state)?.[row]);
  if (!assignment) return;
  const buffer = samples.get(samples.key(assignment.kit, assignment.sample));
  if (!buffer) return;
  // Play sync when context is already running — resume().then() added a microtask every hit.
  whenRunning(() => {
    play(buffer, context.currentTime, row, { preview: true, gain });
  });
};

/**
 * Trigger a drum row from MIDI or the on-screen pads.
 * Record writes only while the drums grid is running, matching the MIDI path.
 */
export const runDrumHit = (state, row, { velocity } = {}) => {
  const vel = midiVelocityToUnit(velocity ?? 127);
  // Audio first — recording dispatch can sync a lot of UI/sequencer work before play.
  previewDrumRow(state, row, vel);
  if (vel <= 0) return;
  if (isDrumsRecording(state) && hasRunningGrid(state)) {
    // Audio-clock step (not UI/heard playhead) — matches jam-station; UI latency was early.
    const timing = getDrumsRecordTiming(state);
    if (timing?.playhead != null) {
      const cell = vel >= 1 ? true : vel;
      dispatch(setMeasureStep(timing.playBar, row, timing.playhead, cell));
    }
  }
};
