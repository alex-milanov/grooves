import { div, span, label, input } from 'iblokz-snabbdom-helpers';
import { dispatch } from 'iblokz-state';
import { hasHmrRuntime, isDevMode } from '../../../util/dev-mode';
import { isLoopsWorkspace } from '../../../state/ui';
import { setNativeCapturePad, setRecordLatencyPad } from '../../../state/audio';
import {
  context,
  getOutputLatency,
  getRecordLatencyPad,
  setRecordLatencyPad as applyRecordLatencyPad,
  getNativeCapturePad,
  setNativeCapturePad as applyNativeCapturePad,
} from '../../../services/audio';
import { isCapacitorAndroid } from '../../../util/capacitor-env';

const PAD_SLIDER_MAX_MS = 300;

const formatMs = (seconds) => `${((Number(seconds) || 0) * 1000).toFixed(1)} ms`;

const padSlider = ({ labelText, ariaLabel, seconds, onInput }) =>
  label('.side-pane-debug-slider', [
    span('.side-pane-debug-row', `${labelText}: ${formatMs(seconds)}`),
    input({
      props: {
        type: 'range',
        min: 0,
        max: PAD_SLIDER_MAX_MS,
        step: 1,
        value: Math.round((Number(seconds) || 0) * 1000),
        'aria-label': ariaLabel,
      },
      on: {
        input: (ev) => onInput(Number(ev.target.value) / 1000),
      },
    }),
  ]);

const loopsLatencyDebug = (state) => {
  const base = context.baseLatency ?? 0;
  const output = context.outputLatency ?? 0;
  const detected = getOutputLatency(context);
  const recordPad = state.audio?.recordLatencyPad ?? getRecordLatencyPad();
  const nativePad = state.audio?.nativeCapturePad ?? getNativeCapturePad();
  const native = isCapacitorAndroid();
  return [].concat(
    [
      span('.side-pane-group-label', 'Loops latency'),
      span('.side-pane-debug-row', `Base: ${formatMs(base)}`),
      span('.side-pane-debug-row', `Output: ${formatMs(output)}`),
      span('.side-pane-debug-row', `Detected: ${formatMs(detected)}`),
      padSlider({
        labelText: 'Record pad',
        ariaLabel: 'Loop record latency pad',
        seconds: recordPad,
        onInput: (seconds) => {
          applyRecordLatencyPad(seconds);
          dispatch(setRecordLatencyPad(seconds));
        },
      }),
      span('.side-pane-debug-row', `Take skip: ${formatMs(detected + recordPad)}`),
    ],
    native
      ? [
          padSlider({
            labelText: 'Native pad',
            ariaLabel: 'Native capture latency pad',
            seconds: nativePad,
            onInput: (seconds) => {
              applyNativeCapturePad(seconds);
              dispatch(setNativeCapturePad(seconds));
            },
          }),
          span('.side-pane-debug-row', `Native skip: ${formatMs(detected + nativePad)}`),
        ]
      : [],
  );
};

/** Dev pane — session flags, plus Loops latency readout and pad sliders. */
export default (state) => {
  const workspace = state.ui?.activeWorkspace ?? 'drums';
  const load = hasHmrRuntime() ? 'HMR' : 'static';

  return div(
    '.side-pane-debug',
    [].concat(
      [
        span('.side-pane-group-label', 'Session'),
        span('.side-pane-debug-row', `Dev mode: ${isDevMode() ? 'on' : 'off'}`),
        span('.side-pane-debug-row', `Load: ${load}`),
        span('.side-pane-debug-row', `Workspace: ${workspace}`),
      ],
      isLoopsWorkspace(state) ? loopsLatencyDebug(state) : [],
    ),
  );
};
