import { context } from './graph';
import { repairCaptureBuffer } from '../../util/pcm-capture-repair';

/** ~21ms window @ 48kHz — steadier than 512, snappier than 2048. */
const ANALYSER_FFT = 1024;
/** Release per 60 Hz frame (instant attack). Higher = smoother, lower = twitchier. */
const PEAK_DECAY = 0.82;
const PEAK_FRAME_MS = 1000 / 60;
/** Display EMA — lower = smoother / less chatter. */
const DISPLAY_SMOOTH = 0.28;
const DISPLAY_ATTACK = 0.55;

let source = null;
let analyser = null;
let timeData = null;
let peak = 0;
let display = 0;
let attachedStream = null;
let lastLevelAt = 0;
let gainLinear = 1;

const levelFrames = () => {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const frames = lastLevelAt ? Math.max(0, (now - lastLevelAt) / PEAK_FRAME_MS) : 1;
  lastLevelAt = now;
  return frames;
};

const frameMix = (coeff, frames) => 1 - (1 - coeff) ** frames;

const teardown = () => {
  try {
    analyser?.disconnect();
  } catch {
    /* noop */
  }
  try {
    source?.disconnect();
  } catch {
    /* noop */
  }
  source = null;
  analyser = null;
  timeData = null;
  attachedStream = null;
  peak = 0;
  display = 0;
  lastLevelAt = 0;
};

/**
 * Tap the live mic for a post-trim level meter (no audible monitor).
 * @param {MediaStream} stream
 * @param {number} [gainLinear=1]
 */
export const attachInputMonitor = (stream, gainLinear = 1) => {
  if (!stream || typeof context.createAnalyser !== 'function') {
    detachInputMonitor();
    return;
  }
  if (attachedStream === stream && analyser) {
    setInputMonitorGain(gainLinear);
    return;
  }
  teardown();
  try {
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = ANALYSER_FFT;
    analyser.smoothingTimeConstant = 0;
    timeData = new Float32Array(analyser.fftSize);
    // Read the raw stream so packed 16-bit USB samples can be unpacked
    // before input trim; a gain node would scramble those bit patterns.
    source.connect(analyser);
    attachedStream = stream;
    setInputMonitorGain(gainLinear);
    peak = 0;
    display = 0;
    lastLevelAt = 0;
  } catch (err) {
    console.warn('input monitor attach failed:', err);
    teardown();
  }
};

export const setInputMonitorGain = (nextGain) => {
  gainLinear = Math.max(0, Number.isFinite(nextGain) ? nextGain : 1);
};

export const detachInputMonitor = () => {
  teardown();
};

/**
 * Smoothed peak (0…1+) — decay follows elapsed time so a slower UI clock
 * keeps the same release as the old per-RAF meter.
 * Values above 1 mean post-trim clip risk.
 */
export const getInputLevel = () => {
  const frames = levelFrames();
  const decay = PEAK_DECAY ** frames;
  if (!analyser || !timeData) {
    peak *= decay;
    display *= decay;
    if (peak < 0.001) peak = 0;
    if (display < 0.001) display = 0;
    return display;
  }
  analyser.getFloatTimeDomainData(timeData);
  repairCaptureBuffer(attachedStream, timeData);
  let max = 0;
  for (let i = 0; i < timeData.length; i++) {
    const v = Math.abs(timeData[i] * gainLinear);
    if (v > max) max = v;
  }
  peak = Math.max(max, peak * decay);
  if (peak < 0.001) peak = 0;
  // Follow peaks a bit faster than release, but still eased.
  const mix = frameMix(peak > display ? DISPLAY_ATTACK : DISPLAY_SMOOTH, frames);
  display += (peak - display) * mix;
  if (display < 0.001) display = 0;
  return display;
};
