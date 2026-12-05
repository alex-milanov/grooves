import { context } from './graph';

const RECORDER_BITRATE = 256000;

const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
];

/** Browser defaults for calls — bad for loop/music capture. */
const PROCESSED_AUDIO = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** Music-friendly: disable call DSP when the UA honors the flags. */
const RAW_AUDIO = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

export const listInputDevices = () =>
  navigator.mediaDevices
    ?.enumerateDevices()
    .then((devices) => devices.filter((d) => d.kind === 'audioinput')) ?? Promise.resolve([]);

/** @param {'mono'|'stereo'} [channels] */
const channelCountFor = (channels) => (channels === 'mono' ? 1 : 2);

const audioConstraints = (
  deviceId = 'default',
  { processMic = false, channels = 'stereo' } = {},
) => {
  const processing = processMic ? PROCESSED_AUDIO : RAW_AUDIO;
  const channelCount = channelCountFor(channels);
  const audio = {
    ...processing,
    channelCount: { ideal: channelCount },
  };
  if (deviceId && deviceId !== 'default') {
    audio.deviceId = { exact: deviceId };
  }
  return { audio };
};

/**
 * Open mic stream.
 * @param {string} [deviceId='default']
 * @param {{ processMic?: boolean, channels?: 'mono'|'stereo' }} [opts]
 */
export const createInputStream = (
  deviceId = 'default',
  { processMic = false, channels = 'stereo' } = {},
) => {
  if (!navigator.mediaDevices?.getUserMedia) {
    const where = typeof location !== 'undefined' ? location.origin : 'this origin';
    return Promise.reject(
      new Error(
        `Microphone needs a secure context (https:// or http://localhost). Current: ${where}`,
      ),
    );
  }
  return navigator.mediaDevices.getUserMedia(
    audioConstraints(deviceId, { processMic, channels }),
  );
};

const pickRecorderMimeType = () => {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return undefined;
  return RECORDER_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
};

const createMediaRecorder = (stream) => {
  const mimeType = pickRecorderMimeType();
  const attempts = [];
  if (mimeType) {
    attempts.push({ mimeType, audioBitsPerSecond: RECORDER_BITRATE });
    attempts.push({ mimeType });
  }
  attempts.push({ audioBitsPerSecond: RECORDER_BITRATE });
  attempts.push({});

  for (const options of attempts) {
    try {
      return new MediaRecorder(stream, options);
    } catch {
      // try next
    }
  }
  return new MediaRecorder(stream);
};

/**
 * @param {MediaStream} stream
 * @param {{ gain?: number, channels?: 'mono'|'stereo' }} [opts] — linear amplitude (1 = unity); routed via Web Audio when ≠ 1
 */
export const createRecorder = (stream, { gain = 1, channels = 'stereo' } = {}) => {
  let recordStream = stream;
  let teardown = () => {};
  const channelCount = channelCountFor(channels);

  // Force gain graph (even at unity) when mono so we don't upmix to stereo on the destination.
  const needGraph = (Number.isFinite(gain) && gain !== 1) || channels === 'mono';

  if (needGraph) {
    const source = context.createMediaStreamSource(stream);
    const gainNode = context.createGain();
    gainNode.gain.value = Math.max(0, Number.isFinite(gain) ? gain : 1);
    const dest = context.createMediaStreamDestination();
    dest.channelCount = channelCount;
    dest.channelCountMode = 'explicit';
    source.connect(gainNode);
    gainNode.connect(dest);
    recordStream = dest.stream;
    teardown = () => {
      try {
        source.disconnect();
      } catch {
        /* noop */
      }
      try {
        gainNode.disconnect();
      } catch {
        /* noop */
      }
    };
  }

  const recorder = createMediaRecorder(recordStream);
  const chunks = [];
  let settled = false;
  const blobType = recorder.mimeType || 'audio/webm';

  recorder.addEventListener('dataavailable', (e) => {
    if (e.data?.size) chunks.push(e.data);
  });

  let resolveStopped;
  const stopped = new Promise((resolve) => {
    resolveStopped = resolve;
  });

  const settle = (blob) => {
    if (settled) return;
    settled = true;
    teardown();
    resolveStopped(blob);
  };

  recorder.addEventListener('stop', () => {
    const blob =
      chunks.length === 1
        ? chunks[0]
        : new Blob(chunks, { type: chunks[0]?.type ?? blobType });
    settle(blob);
  });

  return {
    start: (whenMs = 0) => {
      if (settled || recorder.state !== 'inactive') return;
      if (whenMs > 0) {
        setTimeout(() => {
          if (!settled && recorder.state === 'inactive') recorder.start();
        }, whenMs);
      } else {
        recorder.start();
      }
    },
    stop: () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
        return;
      }
      // Stop before start (e.g. cancel during count-in) — don't leave `stopped` hanging.
      settle(new Blob([], { type: blobType }));
    },
    get state() {
      return recorder.state;
    },
    stopped,
    stream: recordStream,
  };
};

export const decodeBlob = (blob) => blob.arrayBuffer().then((buf) => context.decodeAudioData(buf));
