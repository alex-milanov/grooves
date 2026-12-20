/**
 * MediaDevices inventory silo — keeps `state.devices` in sync with
 * `navigator.mediaDevices.enumerateDevices()`.
 *
 * Chromium/Brave + PipeWire often fire `devicechange` on removal but not on
 * addition; a poll with fingerprint `distinctUntilChanged` covers that gap.
 */

import { distinctUntilChanged, switchMap, interval, from } from 'rxjs';
import { dispatch } from 'iblokz-state';
import { restoreNormalAudioMode } from '../util/mic-permission';
import { isCapacitorNative } from '../util/capacitor-env';

/** @type {MediaDeviceInfo} */
const exampleMediaDevice = {
  deviceId: 'default',
  kind: 'audiooutput',
  label: 'Default',
  groupId: 'default',
};

/** @param {MediaDeviceInfo[]} devices */
const refreshDevices = (devices) => (state) => ({ ...state, devices });

/**
 * @param {MediaDeviceKind} [kind] — if set, filter to that kind only
 * @returns {Promise<MediaDeviceInfo[]>}
 */
export const getDevices = (kind) => {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return Promise.resolve([]);
  }
  return navigator.mediaDevices
    .enumerateDevices()
    .then((devices) => (kind ? devices.filter((d) => d.kind === kind) : devices))
    .catch((err) => {
      console.warn('[devices] enumerate failed', err);
      return [];
    });
};

/** Stable key for list equality (sorted; labels included — product name can change). */
const deviceKey = (list) =>
  [...list]
    .map((d) => `${d.kind}:${d.deviceId}:${d.label || ''}`)
    .sort()
    .join('|');

let onStop = () => {};

/** Tear down poll (HMR dispose). */
export const stop = () => onStop();

/**
 * Start device sync into `state.devices`.
 * @param {{ state$: import('rxjs').BehaviorSubject }} opts
 */
export const start = ({ state$ }) => {
  const subs = [];

  const sync = () => getDevices().then((devices) => dispatch(refreshDevices(devices)));

  const boot = async () => {
    // Enumerate without opening the mic so startup stays in MODE_NORMAL.
    if (isCapacitorNative()) await restoreNormalAudioMode();
    await sync();
  };
  boot();

  // Poll: devicechange is flaky on add (PipeWire / some WebViews).
  subs.push(
    interval(2000)
      .pipe(
        switchMap(() => from(getDevices())),
        distinctUntilChanged((a, b) => deviceKey(a) === deviceKey(b)),
      )
      .subscribe((devices) => dispatch(refreshDevices(devices))),
  );

  onStop = () => {
    subs.forEach((sub) => sub.unsubscribe());
    onStop = () => {};
  };
};

export default { start, stop };
