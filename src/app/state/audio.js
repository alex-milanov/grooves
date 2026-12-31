/** Audio engine gate (autoplay / AudioContext suspension). */

export const RECORD_LATENCY_PAD_DEFAULT = 0.1;
export const NATIVE_CAPTURE_PAD_DEFAULT = 0.12;
const LATENCY_PAD_MAX = 0.5;

const clampLatencyPad = (seconds, fallback) => {
  const n = Number(seconds);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(LATENCY_PAD_MAX, Math.max(0, n));
};

export const initialAudio = () => ({
  /** True while AudioContext cannot play until a user gesture. */
  blocked: false,
  /** Extra getUserMedia loop-record pad (s), on top of detected output latency. */
  recordLatencyPad: RECORD_LATENCY_PAD_DEFAULT,
  /** Extra native PCM capture pad (s), used instead of `recordLatencyPad`. */
  nativeCapturePad: NATIVE_CAPTURE_PAD_DEFAULT,
});

export const setAudioBlocked = (blocked) => (state) => {
  const next = !!blocked;
  if (!!state.audio?.blocked === next) return state;
  return {
    ...state,
    audio: { ...(state.audio ?? initialAudio()), blocked: next },
  };
};

export const setRecordLatencyPad = (seconds) => (state) => {
  const recordLatencyPad = clampLatencyPad(seconds, RECORD_LATENCY_PAD_DEFAULT);
  return {
    ...state,
    audio: { ...(state.audio ?? initialAudio()), recordLatencyPad },
  };
};

export const setNativeCapturePad = (seconds) => (state) => {
  const nativeCapturePad = clampLatencyPad(seconds, NATIVE_CAPTURE_PAD_DEFAULT);
  return {
    ...state,
    audio: { ...(state.audio ?? initialAudio()), nativeCapturePad },
  };
};

export default { initialAudio, setAudioBlocked };
