import { distinctUntilChanged, filter, map, pairwise, withLatestFrom } from 'rxjs';
import { dispatch } from 'iblokz-state';
import { patch } from '../state';
import {
  context,
  play,
  resume,
  cancelScheduledAfter,
  cancelAllScheduled,
  getOutputLatency,
  samples,
  setPartDrumsGain,
  fadePartDrumsIn,
} from './audio';
import {
  stepTime,
  transportStartFromLoopPhase,
  barSeconds,
  nextLoopBarTime,
  nextTransportStart,
} from '../util/transport-clock';
import { schedulerClock } from '../util/time';
import { CYCLE_EDGE } from '../util/loop-quantize';
import { DRUMS_TRACK_ID, isTrackScheduling, setTransportStartTime } from '../state/transport';
import { totalSteps, clearCuedBar } from '../state/sequencer';
import { barCount, measuresList } from '../state/sequencer-measures';
import {
  passesProb,
  stepOn,
  stepProb,
  stepRatchet,
  stepReverse,
  stepVel,
} from '../util/step-event';
import { drumsRowCount, getDrumsPattern, getDrumsTrack, rowSample } from '../state/drums';
import { getActiveLoopCycle } from '../state/loops';

const drumsUi = (state) => state.ui?.drums ?? {};

const patchDrumsUi = (state, patch) => ({
  ...state,
  ui: {
    ...state.ui,
    drums: { ...drumsUi(state), ...patch },
  },
});

let state$Ref = null;
let latestCycle = -1;
let cueBoundaryAt = null;
let cueTargetBar = null;
let cueUiHoldStep = null;
/** Measure played by audio cycle 0. */
let barAtCycle0 =
  typeof module !== 'undefined' && module.hot?.data?.barAtCycle0 != null
    ? module.hot.data.barAtCycle0
    : 0;
/** Cap pattern-edit reschedules while a slider/knob is moving. */
const RESCHEDULE_THROTTLE_MS = 16;
let rescheduleTimer = null;
let rescheduleLastAt = 0;
/** `null` = rebuild every row; otherwise a Set of row indices. */
let pendingRescheduleRows;

const stepCount = (state) => totalSteps(state);
const transportStepTime = (state) =>
  stepTime(state.transport.bpm, state.transport.resolution ?? 16);
const cycleDuration = (state) => transportStepTime(state) * stepCount(state);

const barForCycle = (state, cycle) => {
  const bars = Math.max(1, barCount(state));
  return ((((barAtCycle0 % bars) + cycle) % bars) + bars) % bars;
};

const sessionStartTime = (state) => state.transport?.startTime ?? 0;

const patchStartTime = (startTime) => dispatch(setTransportStartTime(startTime));

const audioCycleTiming = (state) => {
  const steps = stepCount(state);
  const duration = cycleDuration(state);
  const dt = transportStepTime(state);
  const now = context.currentTime;
  const startTime = sessionStartTime(state);
  const cycle = Math.floor((now - startTime) / duration);
  const playhead = Math.floor((((now - startTime) % duration) / duration) * steps);
  const cycleBase = startTime + cycle * duration;
  const rescheduleFrom = Math.min(playhead + 1, steps);
  return {
    cycle,
    playhead,
    playBar: barForCycle(state, Math.max(0, cycle)),
    steps,
    rescheduleFrom,
    cutoffTime: cycleBase + rescheduleFrom * dt,
    cycleBase,
    duration,
  };
};

const uiTiming = (state) => {
  const steps = stepCount(state);
  const duration = cycleDuration(state);
  const uiStart = sessionStartTime(state) + getOutputLatency(context);
  const now = context.currentTime;
  if (now < uiStart) return { playhead: -1, playBar: barAtCycle0 };
  const cycle = Math.floor((now - uiStart) / duration);
  const playhead = Math.floor((((now - uiStart) % duration) / duration) * steps);
  return { playhead, playBar: barForCycle(state, Math.max(0, cycle)) };
};

/** Heard-time playhead for VDOM (frame × state); applies post-cue hold. */
export const getDrumsUiTiming = (state) => {
  let { playhead, playBar } = uiTiming(state);
  if (playhead < 0) return { playhead: null, playBar };
  if (cueUiHoldStep != null) {
    if (playhead < cueUiHoldStep) playhead = cueUiHoldStep;
    else cueUiHoldStep = null;
  }
  return { playhead, playBar };
};

/**
 * MIDI / pad record quantize — audio-clock position (no output-latency shift).
 * UI playhead lags by `getOutputLatency` so it matches what you hear; using that
 * for record wrote steps early vs jam-station (raw `currentTime - startTime`).
 */
export const getDrumsRecordTiming = (state) => {
  const startTime = sessionStartTime(state);
  if (startTime <= 0) return { playhead: null, playBar: 0 };
  const now = context.currentTime;
  if (now < startTime) return { playhead: null, playBar: barAtCycle0 };
  const { playhead, playBar } = audioCycleTiming(state);
  if (playhead < 0 || playhead >= stepCount(state)) {
    return { playhead: null, playBar };
  }
  return { playhead, playBar };
};

const playStepAt = (state, bar, step, when, stepDuration, cycle, onlyRows = null) => {
  const rowCount = drumsRowCount(state);
  const measure = measuresList(state)[bar] ?? {};
  for (let row = 0; row < rowCount; row++) {
    if (onlyRows && !onlyRows.includes(row)) continue;
    const cell = measure[row]?.[step];
    if (!stepOn(cell)) continue;
    const vel = stepVel(cell);
    if (vel <= 0) continue;
    const prob = stepProb(cell);
    if (!passesProb(prob, cycle)) continue;

    const assignment = rowSample(getDrumsTrack(state)?.rows?.[row]);
    if (!assignment) continue;
    const buffer = samples.get(samples.key(assignment.kit, assignment.sample));
    if (!buffer) {
      console.warn('sequencer: missing buffer', assignment.kit, assignment.sample);
      continue;
    }

    const ratchet = stepRatchet(cell);
    const reverse = stepReverse(cell);
    const slice = stepDuration / ratchet;
    for (let i = 0; i < ratchet; i++) {
      play(buffer, when + i * slice, row, { gain: vel, reverse });
    }
  }
};

/** Schedule one bar-cycle of hits. `onlyRows` limits work to edited rows. */
const scheduleCycle = (state, cycle, fromStep = 0, onlyRows = null) => {
  if (!isTrackScheduling(state, DRUMS_TRACK_ID)) return;
  const steps = stepCount(state);
  const dt = transportStepTime(state);
  const base = sessionStartTime(state) + cycle * cycleDuration(state);
  const now = context.currentTime;
  const bar = barForCycle(state, cycle);
  for (let step = fromStep; step < steps; step++) {
    const when = base + step * dt;
    if (when <= now) continue;
    playStepAt(state, bar, step, when, dt, cycle, onlyRows);
  }
};

const stepCellEqual = (a, b) => {
  if (a === b) return true;
  const aOn = stepOn(a);
  const bOn = stepOn(b);
  if (!aOn && !bOn) return true;
  if (aOn !== bOn) return false;
  return (
    stepVel(a) === stepVel(b) &&
    stepReverse(a) === stepReverse(b) &&
    stepRatchet(a) === stepRatchet(b) &&
    stepProb(a) === stepProb(b)
  );
};

/** Rows whose pattern cells changed, or `null` when the kit must be rebuilt. */
const changedPatternRows = (prev, next) => {
  if (drumsRowCount(prev) !== drumsRowCount(next)) return null;
  const prevMeasures = measuresList(prev);
  const nextMeasures = measuresList(next);
  if (prevMeasures.length !== nextMeasures.length) return null;
  const steps = stepCount(next);
  const rows = drumsRowCount(next);
  const changed = [];
  for (let row = 0; row < rows; row++) {
    let dirty = false;
    for (let bar = 0; bar < nextMeasures.length && !dirty; bar++) {
      const prevSteps = prevMeasures[bar]?.[row];
      const nextSteps = nextMeasures[bar]?.[row];
      for (let step = 0; step < steps; step++) {
        if (!stepCellEqual(prevSteps?.[step], nextSteps?.[step])) {
          dirty = true;
          break;
        }
      }
    }
    if (dirty) changed.push(row);
  }
  return changed;
};

const changedSampleRows = (prev, next) => {
  if (drumsRowCount(prev) !== drumsRowCount(next)) return null;
  const changed = [];
  const rows = drumsRowCount(next);
  for (let row = 0; row < rows; row++) {
    const a = rowSample(getDrumsTrack(prev)?.rows?.[row]);
    const b = rowSample(getDrumsTrack(next)?.rows?.[row]);
    if ((a?.kit ?? null) !== (b?.kit ?? null) || (a?.sample ?? null) !== (b?.sample ?? null)) {
      changed.push(row);
    }
  }
  return changed;
};

const unionRows = (a, b) => {
  if (a == null || b == null) return null;
  if (!a.length) return b;
  if (!b.length) return a;
  return [...new Set([...a, ...b])];
};

const runScheduling = (state) => {
  if (!isTrackScheduling(state, DRUMS_TRACK_ID)) return;
  const { cycle, duration } = audioCycleTiming(state);

  if (latestCycle === -1) {
    // Cold arm can race (RAF vs resume().then) — clear any grid already queued
    // so we never stack two pattern sets for a cycle.
    cancelScheduledAfter(context.currentTime);
    const c = Math.max(0, cycle);
    scheduleCycle(state, c);
    if (drumsUi(state).cuedBar == null) {
      scheduleCycle(state, c + 1);
      latestCycle = c + 1;
    } else {
      latestCycle = c;
    }
    return;
  }

  if (cycle > latestCycle) {
    scheduleCycle(state, cycle);
    if (drumsUi(state).cuedBar == null) {
      scheduleCycle(state, cycle + 1);
      latestCycle = cycle + 1;
    } else {
      latestCycle = cycle;
    }
    return;
  }

  if (cycle === latestCycle && drumsUi(state).cuedBar == null) {
    const progress = (context.currentTime - sessionStartTime(state) - cycle * duration) / duration;
    if (progress > 0.7) {
      scheduleCycle(state, cycle + 1);
      latestCycle = cycle + 1;
    }
  }
};

const clearCueArm = () => {
  cueBoundaryAt = null;
  cueTargetBar = null;
};

const jumpToBarAt = (state, bar) => {
  const now = context.currentTime;
  barAtCycle0 = bar;
  patchStartTime(now + 0.005);
  cancelScheduledAfter(now);

  const cleared = patchDrumsUi(state, { cuedBar: null });
  latestCycle = -1;
  scheduleCycle(cleared, 0, 0);
  latestCycle = 0;
  clearCueArm();
  cueUiHoldStep = 0;

  dispatch((s) => patchDrumsUi(s, { cuedBar: null, currentBar: bar }));
};

const honorCue = (state) => {
  if (drumsUi(state).cuedBar == null || cueBoundaryAt == null || cueTargetBar == null) {
    if (drumsUi(state).cuedBar == null) clearCueArm();
    return;
  }
  if (context.currentTime + 0.001 < cueBoundaryAt) return;
  jumpToBarAt(state, cueTargetBar);
};

const armCue = (state) => {
  if (drumsUi(state).cuedBar == null) return;
  const { playhead, cycle, cutoffTime, rescheduleFrom, steps, duration, cycleBase } =
    audioCycleTiming(state);
  if (playhead < 0) return;

  cueBoundaryAt = cycleBase + duration;
  cueTargetBar = drumsUi(state).cuedBar;
  cancelScheduledAfter(cutoffTime);
  latestCycle = cycle;
  if (rescheduleFrom < steps) scheduleCycle(state, cycle, rescheduleFrom);
};

const transportTick = (state) => {
  if (!isTrackScheduling(state, DRUMS_TRACK_ID)) return;
  honorCue(state);
  runScheduling(state$Ref?.getValue() ?? state);
};

const clearDrumsStopPending = () =>
  dispatch((s) => ({
    ...s,
    tracks: (s.tracks ?? []).map((t) =>
      t.id === DRUMS_TRACK_ID ? { ...t, transport: { ...t.transport, stopPending: false } } : t,
    ),
  }));

const transportChanged = (a, b) =>
  a.transport?.bpm === b.transport?.bpm &&
  a.transport?.timeSignature?.[0] === b.transport?.timeSignature?.[0] &&
  a.transport?.timeSignature?.[1] === b.transport?.timeSignature?.[1] &&
  a.transport?.resolution === b.transport?.resolution &&
  measuresList(a).length === measuresList(b).length;

const rescheduleRemainder = (state, onlyRows = null) => {
  const { cycle, cutoffTime, rescheduleFrom, steps } = audioCycleTiming(state);
  const scoped = Array.isArray(onlyRows) && onlyRows.length ? onlyRows : null;
  if (!scoped) {
    cancelScheduledAfter(cutoffTime);
    if (rescheduleFrom < steps) scheduleCycle(state, cycle, rescheduleFrom);
    if (drumsUi(state).cuedBar == null) {
      scheduleCycle(state, cycle + 1, 0);
      latestCycle = cycle + 1;
    } else {
      latestCycle = cycle;
    }
    return;
  }

  // Lookahead queues cycle+1 only after 70% of the bar. A row edit before that
  // must not pre-schedule cycle+1, or the later full lookahead stacks a second copy.
  const nextAlreadyScheduled = latestCycle >= cycle + 1;
  for (const row of scoped) {
    cancelScheduledAfter(cutoffTime, row);
    if (rescheduleFrom < steps) scheduleCycle(state, cycle, rescheduleFrom, [row]);
    if (nextAlreadyScheduled && drumsUi(state).cuedBar == null) {
      scheduleCycle(state, cycle + 1, 0, [row]);
    }
  }
};

const clearRescheduleQueue = () => {
  if (rescheduleTimer != null) {
    clearTimeout(rescheduleTimer);
    rescheduleTimer = null;
  }
  pendingRescheduleRows = undefined;
  rescheduleLastAt = 0;
};

const flushReschedule = () => {
  rescheduleTimer = null;
  const rows = pendingRescheduleRows;
  pendingRescheduleRows = undefined;
  rescheduleLastAt = Date.now();
  const state = state$Ref?.getValue();
  if (!state || !isTrackScheduling(state, DRUMS_TRACK_ID) || rows === undefined) return;
  rescheduleRemainder(state, rows == null ? null : [...rows]);
};

const queueReschedule = (rows) => {
  if (rows == null) pendingRescheduleRows = null;
  else if (pendingRescheduleRows !== null) {
    const next = pendingRescheduleRows ?? new Set();
    rows.forEach((row) => next.add(row));
    pendingRescheduleRows = next;
  }
  if (pendingRescheduleRows !== null && pendingRescheduleRows.size === 0) {
    pendingRescheduleRows = undefined;
    return;
  }

  const now = Date.now();
  const wait = RESCHEDULE_THROTTLE_MS - (now - rescheduleLastAt);
  if (wait <= 0) {
    if (rescheduleTimer != null) {
      clearTimeout(rescheduleTimer);
      rescheduleTimer = null;
    }
    flushReschedule();
    return;
  }
  if (rescheduleTimer == null) {
    rescheduleTimer = setTimeout(flushReschedule, wait);
  }
};

const pauseGracefully = (state) => {
  clearRescheduleQueue();
  cancelScheduledAfter(audioCycleTiming(state).cutoffTime);
  // Freeze editing focus on the bar that was playing (or held during cue).
  const holdBar =
    drumsUi(state).cuedBar != null
      ? (drumsUi(state).currentBar ?? 0)
      : (getDrumsUiTiming(state).playBar ?? drumsUi(state).currentBar ?? 0);
  latestCycle = -1;
  clearCueArm();
  cueUiHoldStep = null;
  setPartDrumsGain(1);
  barAtCycle0 = holdBar;
  dispatch((s) => patchDrumsUi(s, { cuedBar: null, currentBar: holdBar }));
};

const stopImmediately = () => {
  clearRescheduleQueue();
  cancelAllScheduled();
  latestCycle = -1;
  clearCueArm();
  cueUiHoldStep = null;
  barAtCycle0 = 0;
  setPartDrumsGain(1);
  dispatch((s) =>
    setTransportStartTime(0)(
      patchDrumsUi(s, {
        currentBar: 0,
        cuedBar: null,
        deleteArmedBar: null,
      }),
    ),
  );
};

const reset = () => {
  clearRescheduleQueue();
  stopImmediately();
};

/** Ensure a usable session anchor; returns the startTime scheduling must use (sync). */
const anchorTransportStart = (state) => {
  const now = context.currentTime;
  const loop = getActiveLoopCycle(state);
  const existing = sessionStartTime(state);
  const resumeLiveGrid = existing > 0 && existing <= now;

  if (!resumeLiveGrid) barAtCycle0 = drumsUi(state).currentBar ?? 0;

  if (loop) {
    const start = transportStartFromLoopPhase(loop.startedAt, now);
    patchStartTime(start);
    const bar = barSeconds(state.transport);
    const nextBar = nextLoopBarTime(state.transport, loop.startedAt, loop.duration, now);
    const remaining = Math.max(0, nextBar - now);
    const intoBar = bar > 0 ? Math.max(0, bar - remaining) : 0;
    const nearEnd = bar > 0 && remaining <= bar * CYCLE_EDGE;
    const nearStart = bar > 0 && intoBar <= bar * CYCLE_EDGE;
    if (!resumeLiveGrid && !nearEnd && !nearStart && remaining > 0.001) {
      fadePartDrumsIn(now, nextBar, 1);
    } else {
      setPartDrumsGain(1);
    }
    return start;
  }
  setPartDrumsGain(1);
  // Future: cold-start downbeat. Past: live grid, including an HMR resume.
  if (existing > 0) return existing;
  const start = nextTransportStart(now);
  patchStartTime(start);
  return start;
};

const remountCyclePreservingPlayhead = (prev, next) => {
  const now = context.currentTime;
  const oldStart = sessionStartTime(prev);
  const oldDuration = cycleDuration(prev);
  const oldDt = transportStepTime(prev);
  const oldCycle = oldDuration > 0 ? Math.floor((now - oldStart) / oldDuration) : 0;
  const playBar = barForCycle(prev, Math.max(0, oldCycle));

  let elapsed = 0;
  if (oldStart && oldDuration > 0) {
    elapsed = (((now - oldStart) % oldDuration) + oldDuration) % oldDuration;
  }
  const oldStepFloat = oldDt > 0 ? elapsed / oldDt : 0;
  const mappedStep = Math.min(
    Math.max(0, Math.floor(oldStepFloat)),
    Math.max(1, stepCount(next)) - 1,
  );
  const frac = oldStepFloat - Math.floor(oldStepFloat);
  const newElapsed = (mappedStep + frac) * transportStepTime(next);
  const newStart = now - newElapsed;

  barAtCycle0 = Math.min(playBar, Math.max(1, barCount(next)) - 1);
  // Drop every future hit from the old tempo grid — partial cutoff left stragglers.
  cancelScheduledAfter(now);
  patchStartTime(newStart);
  latestCycle = -1;
  clearCueArm();
  cueUiHoldStep = null;
  if (drumsUi(next).cuedBar != null) dispatch(clearCuedBar);
  // Don't wait for state$ — patchStartTime is async and scheduling with the old
  // startTime + new BPM stacked a second grid for a cycle or two.
  const nextWithStart = {
    ...next,
    transport: {
      ...next.transport,
      startTime: newStart,
    },
  };
  transportTick(nextWithStart);
};

const drumsTransport = (state) =>
  state.tracks?.find((t) => t.id === DRUMS_TRACK_ID)?.transport ?? {};

const drumsTransportKey = (state) => {
  const tr = drumsTransport(state);
  return `${tr.playing}:${tr.stopPending}:${state.transport?.stopPending}`;
};

let onStop = () => {};
export const stop = (opts) => onStop(opts);

export const start = ({ state$ }) => {
  let subs = [];
  state$Ref = state$;

  // Timer × state — RAF pauses when the screen locks; audio lookahead must not.
  subs.push(
    schedulerClock()
      .pipe(
        withLatestFrom(state$),
        map(([, state]) => state),
        filter((s) => isTrackScheduling(s, DRUMS_TRACK_ID)),
      )
      .subscribe((state) => transportTick(state)),
  );

  subs.push(
    state$
      .pipe(distinctUntilChanged((a, b) => drumsTransportKey(a) === drumsTransportKey(b)))
      .subscribe((state) => {
        const drums = drumsTransport(state);
        const sessionStop = state.transport?.stopPending;

        if (sessionStop || drums.stopPending) {
          stopImmediately();
          if (sessionStop) dispatch(patch(['transport', 'stopPending'], false));
          if (drums.stopPending) clearDrumsStopPending();
          return;
        }

        if (drums.playing) {
          resume().then(() => {
            const s = state$Ref.getValue();
            // Drop anything RAF already queued on the playing transition.
            cancelAllScheduled();
            const startTime = anchorTransportStart(s);
            latestCycle = -1;
            // Schedule against the anchor we just chose — don't wait for state$.
            transportTick({
              ...s,
              transport: {
                ...s.transport,
                startTime,
              },
            });
          });
        } else {
          pauseGracefully(state);
        }
      }),
  );

  subs.push(
    state$
      .pipe(
        pairwise(),
        filter(([prev, next]) => !transportChanged(prev, next)),
      )
      .subscribe(([prev, next]) => {
        if (isTrackScheduling(next, DRUMS_TRACK_ID)) {
          remountCyclePreservingPlayhead(prev, next);
          return;
        }
        // Stopped/paused: drop the stale grid anchor so the next play cold-starts
        // cleanly (old startTime + new BPM was a second overlapping pattern).
        if ((next.transport?.startTime ?? 0) > 0) {
          patchStartTime(0);
        }
      }),
  );

  subs.push(
    state$
      .pipe(
        filter((s) => isTrackScheduling(s, DRUMS_TRACK_ID)),
        pairwise(),
        filter(([prev, next]) => drumsUi(prev).cuedBar !== drumsUi(next).cuedBar),
      )
      .subscribe(([, next]) => {
        if (drumsUi(next).cuedBar == null) {
          clearCueArm();
          rescheduleRemainder(next);
          return;
        }
        armCue(next);
      }),
  );

  subs.push(
    state$
      .pipe(
        filter((s) => isTrackScheduling(s, DRUMS_TRACK_ID)),
        pairwise(),
      )
      .subscribe(([prev, next]) => {
        if (drumsRowCount(prev) !== drumsRowCount(next)) {
          queueReschedule(null);
          return;
        }
        const patternChanged = getDrumsPattern(prev)?.measures !== getDrumsPattern(next)?.measures;
        const sampleRows = changedSampleRows(prev, next);
        if (!patternChanged && !sampleRows?.length) return;
        const patternRows = patternChanged ? changedPatternRows(prev, next) : [];
        queueReschedule(unionRows(patternRows, sampleRows ?? []));
      }),
  );

  onStop = ({ keepTransport = false } = {}) => {
    state$Ref = null;
    if (keepTransport) {
      clearRescheduleQueue();
      cancelAllScheduled();
      latestCycle = -1;
    } else {
      reset();
    }
    subs.forEach((sub) => sub.unsubscribe());
    subs = [];
  };
};

if (typeof module !== 'undefined' && module.hot) {
  module.hot.dispose((data) => {
    data.barAtCycle0 = barAtCycle0;
  });
}

export default { start, stop };
