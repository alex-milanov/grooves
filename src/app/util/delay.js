/** Named timeouts — cancel by ref, or detect if still pending (e.g. long-press vs click). */

const timers = Object.create(null);

const setTimer = (ref, value) => Object.assign(timers, {[ref]: value});
const clearTimer = ref => setTimer(ref, null);

export const LONG_PRESS_MS = 450;

export const delay = (ref, fn, ms = LONG_PRESS_MS) => (
  clearDelay(ref),
  setTimer(ref, setTimeout(() => (
    clearTimer(ref),
    fn()
  ), ms))
);

export const hasDelay = (ref) => timers[ref] !== null;

export const clearDelay = ref => !hasDelay(ref) || (
  clearTimeout(timers[ref]),
  clearTimer(ref)
);

