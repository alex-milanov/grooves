import { Observable, share } from 'rxjs';
import { stepTime } from './transport-clock';

/** UI VDOM samples at 1/4 step — enough for playhead steps and ×4 ratchet slices. */
export const UI_STEP_FRACTION = 1 / 4;

/** One shared RAF clock for UI (js-loop-station / world-metronome). */
const frame$ = new Observable((subscriber) => {
  let id = 0;
  const tick = (t) => {
    subscriber.next(t);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}).pipe(share({ resetOnRefCountZero: true }));

export const frame = () => frame$;

/** Sequencer lookahead interval. Timers keep running when RAF pauses on screen lock. */
export const SCHEDULER_TICK_MS = 25;

/**
 * Timer clock for audio scheduling. Hidden pages stop requestAnimationFrame,
 * so the drum grid cannot depend on the UI RAF.
 */
const schedulerClock$ = new Observable((subscriber) => {
  let id = 0;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    subscriber.next(typeof performance !== 'undefined' ? performance.now() : Date.now());
    id = setTimeout(tick, SCHEDULER_TICK_MS);
  };
  tick();
  return () => {
    stopped = true;
    clearTimeout(id);
  };
}).pipe(share({ resetOnRefCountZero: true }));

export const schedulerClock = () => schedulerClock$;

/** Minimum gap between clock-driven UI patches (ms). */
export const uiFrameIntervalMs = (transport = {}) => {
  const bpm = Number(transport.bpm) || 120;
  const resolution = Number(transport.resolution) || 16;
  return stepTime(bpm, resolution) * 1000 * UI_STEP_FRACTION;
};
