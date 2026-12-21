import { Observable, share } from 'rxjs';
import { stepTime } from './transport-clock';

/** UI VDOM samples at 1/4 step — enough for playhead steps and ×4 ratchet slices. */
export const UI_STEP_FRACTION = 1 / 4;

/** One shared RAF clock for UI + schedulers (js-loop-station / world-metronome). */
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

/** Minimum gap between clock-driven UI patches (ms). */
export const uiFrameIntervalMs = (transport = {}) => {
  const bpm = Number(transport.bpm) || 120;
  const resolution = Number(transport.resolution) || 16;
  return stepTime(bpm, resolution) * 1000 * UI_STEP_FRACTION;
};
