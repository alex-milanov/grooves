/** Encode an AudioBuffer to OGG/Opus when MediaRecorder supports it. */

const OGG_MIME_CANDIDATES = ['audio/ogg;codecs=opus', 'audio/ogg'];

export const oggMimeType = () => {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  return OGG_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
};

/**
 * Play the buffer into a MediaRecorder. Realtime, so a 4-bar bounce waits
 * about as long as the audio itself.
 */
export const bufferToOgg = (buffer) =>
  new Promise((resolve, reject) => {
    const mime = oggMimeType();
    if (!mime) {
      reject(new Error('This browser cannot encode OGG audio'));
      return;
    }

    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(dest);

    const chunks = [];
    const recorder = new MediaRecorder(dest.stream, { mimeType: mime });
    recorder.ondataavailable = (ev) => {
      if (ev.data?.size) chunks.push(ev.data);
    };
    recorder.onerror = () => {
      ctx.close().catch(() => {});
      reject(new Error('OGG encode failed'));
    };
    recorder.onstop = () => {
      ctx.close().catch(() => {});
      resolve(new Blob(chunks, { type: 'audio/ogg' }));
    };

    const stop = () => {
      try {
        source.stop();
      } catch (_) {
        /* already stopped */
      }
      if (recorder.state !== 'inactive') recorder.stop();
    };

    recorder.start();
    source.start();
    source.onended = stop;
    setTimeout(stop, Math.ceil(buffer.duration * 1000) + 250);
  });
