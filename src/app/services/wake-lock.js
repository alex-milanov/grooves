import { distinctUntilChanged, map } from 'rxjs';
import { anySessionActivity } from '../state/transport';
import { isCapacitorNative } from '../util/capacitor-env';

/**
 * Keep the screen awake while anything is audibly active (mobile idle dim / lock):
 * global session play, per-workspace track play, or loop slot play/record/overdub.
 * Prefers Screen Wake Lock API; on Capacitor falls back to @capacitor-community/keep-awake.
 */

let wakeLock = null;
let capKeepAwake = false;
let wanted = false;

const isCapacitor = () => isCapacitorNative();

const supportedBrowser = () =>
  typeof navigator !== 'undefined' && navigator.wakeLock?.request != null;

const releaseBrowser = async () => {
  const lock = wakeLock;
  wakeLock = null;
  if (!lock) return;
  try {
    await lock.release();
  } catch (_) {
    /* already released */
  }
};

const releaseCap = async () => {
  if (!capKeepAwake) return;
  try {
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    await KeepAwake.allowSleep();
  } catch (_) {
    /* plugin missing / not native */
  }
  capKeepAwake = false;
};

const release = async () => {
  await releaseBrowser();
  await releaseCap();
};

const requestBrowser = async () => {
  if (!supportedBrowser() || !wanted || document.visibilityState !== 'visible') return;
  if (wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch (_) {
    wakeLock = null;
  }
};

const requestCap = async () => {
  if (!isCapacitor() || !wanted) return;
  if (capKeepAwake) return;
  try {
    const { KeepAwake } = await import('@capacitor-community/keep-awake');
    await KeepAwake.keepAwake();
    capKeepAwake = true;
  } catch (_) {
    capKeepAwake = false;
  }
};

const request = async () => {
  if (isCapacitor()) {
    await requestCap();
    // Also try browser Wake Lock if the WebView exposes it
    await requestBrowser();
    return;
  }
  await requestBrowser();
};

const sync = (playing) => {
  wanted = !!playing;
  if (wanted) request();
  else release();
};

const onVisibilityChange = () => {
  if (document.visibilityState === 'visible' && wanted) request();
};

let onStop = () => {};
export const stop = () => onStop();

export const start = ({ state$ }) => {
  stop();

  if (!supportedBrowser() && !isCapacitor()) {
    onStop = () => {};
    return;
  }

  const subs = [];

  document.addEventListener('visibilitychange', onVisibilityChange);

  sync(anySessionActivity(state$.getValue()));

  subs.push(
    state$
      .pipe(
        map((s) => anySessionActivity(s)),
        distinctUntilChanged(),
      )
      .subscribe(sync),
  );

  onStop = () => {
    wanted = false;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    release();
    subs.forEach((sub) => sub.unsubscribe());
    onStop = () => {};
  };
};

export default {
  start,
  stop,
};
