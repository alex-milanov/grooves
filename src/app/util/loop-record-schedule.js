import { context } from '../services/audio';
import {
  barSeconds,
  nextBarTime,
  nextLocalBarTime,
  nextLoopBarTime,
} from './transport-clock';
import { CYCLE_EDGE } from './loop-quantize';
import { getActiveLoopCycle } from '../state/loops';
import {
  anySessionActivity,
  DRUMS_TRACK_ID,
  hasRunningCycle,
  isTrackScheduling,
} from '../state/transport';

/** Cold-start downbeat: prefer a shared future transport anchor when present. */
const coldStartAt = (state, now = context.currentTime) => {
  const start = state.transport?.startTime ?? 0;
  return start > now + 0.001 ? start : now;
};

/** Bar grid from session, playing drums, or a playing loop. */
const nextAlignedBarTime = (state, fromTime = context.currentTime) => {
  const start = state.transport?.startTime ?? 0;
  const onDrumsGrid =
    start > 0 && (state.transport?.playing || isTrackScheduling(state, DRUMS_TRACK_ID));
  if (onDrumsGrid) return nextBarTime(state.transport, fromTime, start);

  const loop = getActiveLoopCycle(state);
  if (loop) {
    return nextLoopBarTime(state.transport, loop.startedAt, loop.duration, fromTime);
  }

  return nextLocalBarTime(state.transport, fromTime);
};

const clearArmFields = {
  countInAt: null,
  countInSilent: false,
  partialPlay: false,
  leadPadSeconds: 0,
};

/** Position within the current aligned bar. */
const barProgress = (state, now = context.currentTime) => {
  const bar = barSeconds(state.transport);
  const nextBar = nextAlignedBarTime(state, now);
  const prevBar = nextBar - bar;
  const elapsed = now - prevBar;
  const remaining = nextBar - now;
  const progress = bar > 0 ? elapsed / bar : 0;
  return { bar, nextBar, prevBar, elapsed, remaining, progress };
};

/** Count-in + bar align for record arm only. `now` = UI/MIDI trigger time. */
export const emptySlotRecordSchedule = (state, clickOn, now = context.currentTime) => {
  const bar = barSeconds(state.transport);
  const playing = anySessionActivity(state);

  if (playing) {
    const { nextBar, prevBar, remaining, progress } = barProgress(state, now);

    // Live grid (sequencer/session): no audible click — drums are the pulse.
    // Still set countInAt so the ring fills while waiting for the downbeat.
    if (remaining <= bar * CYCLE_EDGE) {
      return {
        startedAt: nextBar,
        ...clearArmFields,
        countInAt: now,
        countInSilent: true,
      };
    }

    // First 1/8 of the bar — punch in at trigger; lead pad uses the same arm time.
    if (progress <= CYCLE_EDGE) {
      return {
        startedAt: prevBar,
        ...clearArmFields,
      };
    }

    // Mid-bar — wait for the next downbeat (visual count-in only).
    return {
      startedAt: nextBar,
      ...clearArmFields,
      countInAt: now,
      countInSilent: true,
    };
  }

  if (clickOn) {
    // No live grid — count-in starts on the hit (shared future transport anchor if any).
    const countInAt = coldStartAt(state, now);
    return {
      startedAt: countInAt + bar,
      ...clearArmFields,
      countInAt,
      countInSilent: false,
    };
  }

  return {
    startedAt: nextLocalBarTime(state.transport, now),
    ...clearArmFields,
  };
};

/** Play arm — no count-in; partial join only mid-cycle on a running grid. `now` = trigger. */
export const slotPlaySchedule = (state, slotIndex = null, now = context.currentTime) => {
  const { bar, nextBar, prevBar, remaining, progress } = barProgress(state, now);

  if (!hasRunningCycle(state, slotIndex)) {
    return {
      startedAt: coldStartAt(state, now),
      ...clearArmFields,
    };
  }

  if (remaining <= bar * CYCLE_EDGE) {
    return {
      startedAt: nextBar,
      ...clearArmFields,
    };
  }

  if (progress <= CYCLE_EDGE) {
    return {
      startedAt: prevBar,
      ...clearArmFields,
    };
  }

  return {
    startedAt: nextBar,
    ...clearArmFields,
    countInAt: now,
    countInSilent: true,
    partialPlay: true,
  };
};

export { nextAlignedBarTime };
