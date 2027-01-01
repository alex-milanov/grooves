import { context } from 'iblokz-audio';

export const FDN_WORKLET_NAME = 'grooves-fdn';

let workletReady = null;

const setParam = (param, value) => {
  if (!param || param.value === Math.fround(value)) return;
  param.value = value;
};

/** Parcel-resolved URL for the classic FDN processor script. */
export const fdnWorkletUrl = () => new URL('./fdn-processor.js', import.meta.url);

/** Higher Decay darkens the tail. */
export const dampingFromDecay = (decay) => {
  const t = Math.min(1, Math.max(0, (Math.max(0.1, decay) - 0.1) / 7.9));
  return 0.15 + t * 0.7;
};

export const loadReverbWorklet = () => {
  if (workletReady) return workletReady;
  if (!context.audioWorklet?.addModule) {
    workletReady = Promise.reject(new Error('AudioWorklet is unavailable'));
    return workletReady;
  }
  const url = fdnWorkletUrl();
  workletReady = context.audioWorklet.addModule(url).catch((err) => {
    // HMR can reload this module after the processor is already registered.
    if (String(err?.message ?? err).includes('already')) return;
    throw err;
  });
  return workletReady;
};

const attachWorklet = (bus) => {
  if (bus.node || bus.failed) return;
  try {
    const node = new AudioWorkletNode(context, FDN_WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
    });
    bus.input.connect(node);
    node.connect(bus.output);
    bus.node = node;
    const prefs = bus.prefs ?? {};
    bus.prefs = null;
    applyReverbBus(bus, prefs);
  } catch (err) {
    bus.failed = true;
    console.warn('FDN reverb worklet failed', err);
  }
};

export const applyReverbBus = (bus, prefs = {}) => {
  const seconds = prefs.seconds ?? 3;
  const decay = prefs.decay ?? 2;
  if (bus.node && bus.prefs?.seconds === seconds && bus.prefs?.decay === decay) return;
  bus.prefs = { seconds, decay, dry: 0, wet: 1 };
  if (!bus.node) return;
  setParam(bus.node.parameters.get('t60'), seconds);
  setParam(bus.node.parameters.get('damping'), dampingFromDecay(decay));
};

/**
 * FDN send bus. Input/output gains exist immediately; the worklet attaches
 * once `addModule` resolves so graph wiring can stay synchronous.
 */
export const createReverbBus = (prefs = {}) => {
  const input = context.createGain();
  const output = context.createGain();
  const bus = { input, output, node: null, prefs: null, failed: false };
  applyReverbBus(bus, prefs);
  loadReverbWorklet()
    .then(() => attachWorklet(bus))
    .catch((err) => {
      bus.failed = true;
      console.warn('FDN reverb worklet failed', err);
    });
  return bus;
};
