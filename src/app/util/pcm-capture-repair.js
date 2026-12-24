/**
 * Detect Android USB capture that arrives as 16-bit PCM in a float buffer.
 * The native fallback probe uses this to leave a broken WebView stream.
 */

const bitsF32 = new Float32Array(1);
const bitsU32 = new Uint32Array(bitsF32.buffer);

const sampleBits = (sample) => {
  bitsF32[0] = sample;
  return bitsU32[0];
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
