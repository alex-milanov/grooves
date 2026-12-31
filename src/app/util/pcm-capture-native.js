/**
 * Android native PCM capture → MediaStream.
 * WebView getUserMedia asks the HAL for float samples; some USB headsets
 * return unconverted 16-bit words. AudioRecord reads PCM_16BIT instead.
 */

import { context } from '../services/audio/graph';
import { NATIVE_CAPTURE_PAD_DEFAULT } from '../state/audio';
import { isCapacitorAndroid } from './capacitor-env';

const RING_SECONDS = 0.08;
const PROCESSOR_FRAMES = 512;
const NATIVE_CAPTURE_PAD_MAX = 0.5;

let nativeCapturePad = NATIVE_CAPTURE_PAD_DEFAULT;

const clampNativePad = (seconds) => {
  const n = Number(seconds);
  if (!Number.isFinite(n)) return NATIVE_CAPTURE_PAD_DEFAULT;
  return Math.min(NATIVE_CAPTURE_PAD_MAX, Math.max(0, n));
};

/** Configured native capture pad (s), even when capture is idle. */
export const getNativeCapturePad = () => nativeCapturePad;

/** @param {number} seconds */
export const setNativeCapturePad = (seconds) => {
  nativeCapturePad = clampNativePad(seconds);
  if (active) captureLatency = nativeCapturePad;
  return nativeCapturePad;
};

const nativePlugin = () => window.Capacitor?.Plugins?.PcmCapture;

/** @type {{ stop: () => Promise<void> } | null} */
let active = null;
let captureLatency = 0;

const decodePcmFloats = (b64) => {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Float32Array(bytes.buffer);
};

/** True when the in-tree PcmCapture plugin is in this APK. */
export const hasNativePcmCapture = () =>
  isCapacitorAndroid() && typeof nativePlugin()?.start === 'function';

/**
 * Seconds native capture lags the transport after a sample is played.
 * Loops skip this from the take head and keep recording until the tail arrives.
 */
export const getNativeCaptureLatency = () => (active ? captureLatency : 0);

/**
 * Open native 16-bit capture and wrap it as a MediaStream for Loops.
 * @param {{ channels?: 'mono'|'stereo' }} [opts]
 * @returns {Promise<MediaStream>}
 */
export const createNativeInputStream = async ({ channels = 'stereo' } = {}) => {
  const plugin = nativePlugin();
  if (!plugin?.start) {
    throw new Error('PcmCapture plugin missing — rebuild/reinstall APK');
  }
  if (typeof context.createMediaStreamDestination !== 'function') {
    throw new Error('MediaStreamDestination unavailable');
  }
  if (typeof context.createScriptProcessor !== 'function') {
    throw new Error('ScriptProcessor unavailable');
  }

  await stopNativeInputStream();

  const channelCount = channels === 'mono' ? 1 : 2;
  // USB headset mics are mono; SoundTree’s working path was PCM_16BIT mono.
  const started = await plugin.start({
    sampleRate: context.sampleRate || 48000,
    channelCount: 1,
  });
  const nativeChannels = started?.channelCount === 2 ? 2 : 1;
  const ringSize = Math.max(
    PROCESSOR_FRAMES * 4,
    Math.round((context.sampleRate || 48000) * RING_SECONDS) * nativeChannels,
  );
  const ring = new Float32Array(ringSize);
  let write = 0;
  let read = 0;
  let filled = 0;

  const pushSamples = (samples) => {
    for (let i = 0; i < samples.length; i++) {
      ring[write] = samples[i];
      write = (write + 1) % ringSize;
      if (filled < ringSize) filled++;
      else read = (read + 1) % ringSize;
    }
  };

  const pullFrame = (out, frame, channelsOut) => {
    if (filled < nativeChannels) {
      for (let ch = 0; ch < channelsOut; ch++) out[ch][frame] = 0;
      return;
    }
    const left = ring[read];
    read = (read + 1) % ringSize;
    filled--;
    let right = left;
    if (nativeChannels === 2) {
      right = ring[read];
      read = (read + 1) % ringSize;
      filled--;
    }
    out[0][frame] = left;
    if (channelsOut > 1) out[1][frame] = right;
  };

  const listener = await plugin.addListener('pcm', (event) => {
    if (!event?.pcm) return;
    pushSamples(decodePcmFloats(event.pcm));
  });

  let dest = context.createMediaStreamDestination();
  dest.channelCount = channelCount;
  let proc = context.createScriptProcessor(PROCESSOR_FRAMES, channelCount, channelCount);
  const sink = context.createGain();
  sink.gain.value = 0;
  // ScriptProcessor needs a live input; a muted constant source keeps the graph
  // pulling native samples even before Loops attaches the meter.
  const pump = context.createConstantSource();
  pump.offset.value = 0;

  proc.onaudioprocess = (ev) => {
    const outputs = [];
    for (let ch = 0; ch < channelCount; ch++) outputs.push(ev.outputBuffer.getChannelData(ch));
    for (let i = 0; i < PROCESSOR_FRAMES; i++) pullFrame(outputs, i, channelCount);
  };

  pump.connect(proc);
  proc.connect(dest);
  proc.connect(sink);
  sink.connect(context.destination);
  pump.start();

  const stream = dest.stream;
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      await listener?.remove?.();
    } catch {
      /* noop */
    }
    try {
      proc.disconnect();
    } catch {
      /* noop */
    }
    try {
      pump.stop();
    } catch {
      /* noop */
    }
    try {
      pump.disconnect();
    } catch {
      /* noop */
    }
    try {
      sink.disconnect();
    } catch {
      /* noop */
    }
    try {
      dest.disconnect();
    } catch {
      /* noop */
    }
    try {
      await plugin.stop();
    } catch {
      /* noop */
    }
    if (active?.stop === stop) {
      active = null;
      captureLatency = 0;
    }
  };

  captureLatency = nativeCapturePad;
  active = { stop };
  for (const track of stream.getAudioTracks()) {
    const nativeStop = track.stop.bind(track);
    track.stop = () => {
      stop();
      nativeStop();
    };
  }
  return stream;
};

/** Stop the current native capture session, if any. */
export const stopNativeInputStream = async () => {
  if (!active) return;
  await active.stop();
};
