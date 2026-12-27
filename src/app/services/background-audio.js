import { distinctUntilChanged, map } from 'rxjs';
import { context, resume } from './audio';
import { anySessionActivity, sessionPause, sessionPlay, sessionStop } from '../state/transport';
import {
  listenNativePlaybackTransport,
  requestPlaybackNotifications,
  startNativePlaybackService,
  stopNativePlaybackService,
  updateNativePlaybackService,
} from '../util/playback-service-native';

/**
 * Keep Web Audio alive across screen lock:
 * - iOS: mark the session as media playback
 * - Android Cap: start the mediaPlayback foreground service while anything is audible
 * - Resume AudioContext if the OS interrupts it during playback
 * - Drive native shade / lock-screen play, pause, and stop
 */

let wanted = false;
let nativeStarted = false;
let askedNotifications = false;
let controlsArmed = false;
let stopTransportListen = () => {};

const setPlaybackAudioSession = () => {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      navigator.audioSession.type = 'playback';
    }
  } catch (_) {
    /* unsupported */
  }
};

const resumeIfWanted = () => {
  if (!wanted) return;
  if (context.state === 'suspended' || context.state === 'interrupted') {
    resume().catch(() => {});
  }
};

const startNative = async (playing) => {
  if (!askedNotifications) {
    askedNotifications = true;
    await requestPlaybackNotifications();
  }
  nativeStarted = nativeStarted
    ? await updateNativePlaybackService(playing)
    : await startNativePlaybackService(playing);
};

const stopNative = async () => {
  nativeStarted = false;
  await stopNativePlaybackService();
};

const onNativeTransport = async (action) => {
  if (action === 'play') {
    setPlaybackAudioSession();
    await resume().catch(() => {});
    sessionPlay();
    return;
  }
  if (action === 'pause') {
    sessionPause();
    return;
  }
  if (action === 'stop') {
    sessionStop();
  }
};

const sync = (state) => {
  const playing = anySessionActivity(state);
  wanted = playing;
  if (playing) {
    controlsArmed = true;
    setPlaybackAudioSession();
    resumeIfWanted();
    startNative(true).catch(() => {});
    return;
  }
  const stopped = (state.transport?.startTime ?? 0) <= 0;
  if (controlsArmed && !stopped) {
    startNative(false).catch(() => {});
    return;
  }
  controlsArmed = false;
  stopNative().catch(() => {});
};

const onVisibilityChange = () => {
  resumeIfWanted();
};

const onContextState = () => {
  resumeIfWanted();
};

let onStop = () => {};
export const stop = () => onStop();

export const start = ({ state$ }) => {
  stop();

  let subs = [];
  setPlaybackAudioSession();
  document.addEventListener('visibilitychange', onVisibilityChange);
  context.addEventListener('statechange', onContextState);
  stopTransportListen = listenNativePlaybackTransport((action) => {
    onNativeTransport(action).catch(() => {});
  });

  sync(state$.getValue());

  subs.push(
    state$
      .pipe(
        map((s) => `${anySessionActivity(s) ? 1 : 0}:${s.transport?.startTime ?? 0}`),
        distinctUntilChanged(),
      )
      .subscribe(() => {
        sync(state$.getValue());
      }),
  );

  onStop = () => {
    wanted = false;
    controlsArmed = false;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    context.removeEventListener('statechange', onContextState);
    stopTransportListen();
    stopTransportListen = () => {};
    stopNative().catch(() => {});
    subs.forEach((sub) => sub.unsubscribe());
    onStop = () => {};
  };
};

export default {
  start,
  stop,
};
