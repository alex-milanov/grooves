// libs
import { init, dispatch } from 'iblokz-state';
import { patchStream } from 'iblokz-snabbdom-helpers';
import { toVNode } from 'snabbdom';
import { map, distinctUntilChanged, filter, merge, withLatestFrom } from 'rxjs';

// state
import { initial } from './state';
import { serializeTheme } from './util/theme';
import { frame, uiFrameIntervalMs } from './util/time';
import { rememberHmrUrlFromLocation } from './util/load-mode';
import { rememberDevModeFromLocation } from './util/dev-mode';
import startCssCompat from './util/css-compat';
import { startFileDropGuard, stopFileDropGuard } from './util/file-drop';
// services
import viewport from './services/viewport';
import library from './services/library';
import loops from './services/loops';
import sequencer from './services/sequencer';
import waveform from './services/waveform';
import mixer from './services/mixer';
import mediaSession from './services/media-session';
import backgroundAudio from './services/background-audio';
import wakeLock from './services/wake-lock';
import midi from './services/midi';
import keyboard from './services/keyboard';
import workspaceSwipe from './services/workspace-swipe';
import audioGate from './services/audio-gate';
import devices from './services/devices';
import { syncLatencyPadsFromState } from './services/audio';

// ui
import ui from './ui';

startCssCompat();

const bootState =
  typeof module !== 'undefined' && module.hot?.data?.state ? module.hot.data.state : initial;
let state$ = init(bootState);
syncLatencyPadsFromState(state$.getValue());

state$.pipe(distinctUntilChanged((a, b) => a.tracks === b.tracks && a.ui === b.ui));
// .subscribe((s) => console.log('state', s));

// services
viewport.start({ state$ });
library.start({ state$ });
loops.start({ state$ });
sequencer.start({ state$ });
waveform.start({ state$ });
mixer.start({ state$ });
mediaSession.start({ state$ });
backgroundAudio.start({ state$ });
wakeLock.start({ state$ });
midi.start({ state$ });
keyboard.start({ state$ });
workspaceSwipe.start({ state$ });
audioGate.start();
devices.start({ state$ });
startFileDropGuard();

// HMR / ?dev= — remember developer UI for this origin (web, Cap, later desktop)
rememberDevModeFromLocation();
// Cap: remember Parcel origin while on HMR so static→dev can return
rememberHmrUrlFromLocation();

// theme change tracking
state$
  .pipe(
    map((s) => serializeTheme(s)),
    distinctUntilChanged(),
  )
  .subscribe((theme) => localStorage.setItem('boilerplate-theme', theme));

// State changes patch immediately. Clock-driven visuals (playhead, rings, meter)
// resample at 1/4 step. The sequencer scheduler uses a timer clock so it can
// keep lookahead going when animation frames pause on screen lock.
let lastUiFrameAt = 0;
const clockUi$ = frame().pipe(
  withLatestFrom(state$),
  filter(([t, state]) => {
    if (t - lastUiFrameAt < uiFrameIntervalMs(state.transport)) return false;
    lastUiFrameAt = t;
    return true;
  }),
  map(([, state]) => state),
);
let vnode$ = merge(state$, clockUi$).pipe(map((state) => ui(state)));
let patchSubscription = patchStream(vnode$, toVNode(document.body));

if (module.hot) {
  module.hot.dispose(function (data) {
    data.state = state$.getValue();
    viewport.stop();
    library.stop();
    loops.stop();
    sequencer.stop({ keepTransport: true });
    waveform.stop();
    mixer.stop();
    mediaSession.stop();
    backgroundAudio.stop();
    wakeLock.stop();
    midi.stop();
    keyboard.stop();
    workspaceSwipe.stop();
    audioGate.stop();
    devices.stop();
    stopFileDropGuard();
    patchSubscription.unsubscribe();
    // vnode$ is a merged Observable, not a Subject — unsubscribing the patch
    // stream drops the frame$ refCount; do not call .complete().
    state$.complete();
  });
  module.hot.accept(function () {
    // Shape changes need a full reload; Parcel often forces one anyway.
    if (module.hot.data?.state) {
      dispatch(() => module.hot.data.state);
      syncLatencyPadsFromState(module.hot.data.state);
    }
  });
}
