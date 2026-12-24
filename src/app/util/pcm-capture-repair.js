/**
 * Repair Android USB capture that arrives as 16-bit PCM in a float buffer.
 * Some HALs leave each 16-bit sample in the high half of a 32-bit word, so
 * Web Audio sees NaNs and huge values instead of amplitudes in [-1, 1].
 */

const bitsF32 = new Float32Array(1);
const bitsU32 = new Uint32Array(bitsF32.buffer);

/** @type {WeakMap<MediaStream, { packed: boolean | null }>} */
const streamState = new WeakMap();

const sampleBits = (sample) => {
  bitsF32[0] = sample;
  return bitsU32[0];
};

const highHalfPcm = (bits) => {
  const hi = bits >>> 16;
  return hi >= 0x8000 ? hi - 0x10000 : hi;
};

/**
 * True when the buffer looks like unconverted 16-bit PCM, not float audio.
 * Silence is ignored: 0.0 already has a zero low half.
 * @param {Float32Array} samples
 */
export const looksLikePackedI16Floats = (samples) => {
  if (!samples?.length) return false;
  const n = Math.min(samples.length, 1024);
  let lowZero = 0;
  let nonzero = 0;
  let wild = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    if ((sampleBits(v) & 0xffff) === 0) lowZero++;
    if (v !== 0) nonzero++;
    if (!Number.isFinite(v) || Math.abs(v) > 1) wild++;
  }
  return nonzero > 8 && lowZero / n > 0.98 && wild > 0;
};

/**
 * Rewrite packed 16-bit high halves into normal float amplitudes.
 * @param {Float32Array} samples
 */
export const unpackPackedI16Floats = (samples) => {
  for (let i = 0; i < samples.length; i++) {
    samples[i] = highHalfPcm(sampleBits(samples[i])) / 32768;
  }
  return samples;
};

/**
 * Unpack a capture buffer when this stream has shown the packed 16-bit layout.
 * Classification waits for a non-silent buffer so a quiet start does not lock
 * the stream as healthy float audio.
 * @param {MediaStream | null | undefined} stream
 * @param {Float32Array} samples
 */
export const repairCaptureBuffer = (stream, samples) => {
  if (!samples?.length) return samples;
  if (!stream) {
    if (looksLikePackedI16Floats(samples)) unpackPackedI16Floats(samples);
    return samples;
  }
  let state = streamState.get(stream);
  if (!state) {
    state = { packed: null };
    streamState.set(stream, state);
  }
  if (state.packed == null) {
    let silent = true;
    for (let i = 0; i < samples.length; i++) {
      if (samples[i] !== 0) {
        silent = false;
        break;
      }
    }
    if (silent) return samples;
    state.packed = looksLikePackedI16Floats(samples);
  }
  if (state.packed) unpackPackedI16Floats(samples);
  return samples;
};
