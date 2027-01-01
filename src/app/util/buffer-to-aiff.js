/** Encode an AudioBuffer as 16-bit AIFF (Apple’s uncompressed PCM). */

const writeString = (view, offset, str) => {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
};

/** 80-bit IEEE 754 extended sample rate used by AIFF COMM chunks. */
const writeSampleRate = (view, offset, sampleRate) => {
  const rate = Math.max(1, Number(sampleRate) || 44100);
  const exponent = Math.floor(Math.log2(rate));
  const mantissa = rate / 2 ** (exponent - 63);
  view.setUint16(offset, exponent + 16383, false);
  const hi = Math.floor(mantissa / 2 ** 32);
  const lo = Math.floor(mantissa - hi * 2 ** 32);
  view.setUint32(offset + 2, hi, false);
  view.setUint32(offset + 6, lo, false);
};

export const bufferToAiff = (buffer) => {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const dataLength = buffer.length * numChannels * bytesPerSample;
  const commSize = 18;
  const ssndSize = 8 + dataLength;
  const formSize = 4 + (8 + commSize) + (8 + ssndSize);
  const arrayBuffer = new ArrayBuffer(8 + formSize);
  const view = new DataView(arrayBuffer);

  writeString(view, 0, 'FORM');
  view.setUint32(4, formSize, false);
  writeString(view, 8, 'AIFF');
  writeString(view, 12, 'COMM');
  view.setUint32(16, commSize, false);
  view.setUint16(20, numChannels, false);
  view.setUint32(22, buffer.length, false);
  view.setUint16(26, bitDepth, false);
  writeSampleRate(view, 28, sampleRate);
  writeString(view, 38, 'SSND');
  view.setUint32(42, ssndSize, false);
  view.setUint32(46, 0, false);
  view.setUint32(50, 0, false);

  const channels = [];
  for (let i = 0; i < numChannels; i++) {
    channels.push(buffer.getChannelData(i));
  }

  let offset = 54;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, false);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/aiff' });
};
